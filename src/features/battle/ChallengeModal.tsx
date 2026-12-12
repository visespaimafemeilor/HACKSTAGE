// Provocările la battle, pe orice ecran (RT-03). Montat o singură dată, în AppShell.
//
// BattleInbox ascultă battle-urile în care ești (useOpenBattles: realtime pe battles, polling la 2 s ca
// rezervă) și face trei lucruri:
//   1. ChallengeModal: o provocare primită (pe echipe sau 1 vs 1), cu countdown până expiră
//      (expires_at de la server + offset-ul de ceas) și butoanele Accept / Refuz;
//   2. intrarea automată în battle: când un battle al tău devine activ (l-ai acceptat tu, un coleg sau
//      adversarul tău), îl face battle-ul curent și te duce pe /battle, de pe orice ecran;
//   3. provocările trimise: dacă adversarul refuză sau provocarea expiră, un toast. Cât timp nu ești pe
//      /battle, tot el apelează battle_next la 2 s (o echipă de boți acceptă doar așa).

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button, ErrorText } from '../../components/ui'
import { serverClockOffset } from '../../lib/supabase'
import { api } from '../../services/api'
import { ApiError, type OpenBattle } from '../../types'
import Toast, { type ToastMsg } from '../map/components/Toast'
import { useTeam } from '../team/useTeam'
import { Avatar } from '../user/Avatar'
import { useSession } from '../user/session'
import { PENDING_SECONDS, questionSeconds } from './constants'
import { battleGame } from './games'
import { currentFromOpen, loadCurrentBattle, saveCurrentBattle } from './currentBattle'
import { useOpenBattles } from './liveBattle'

const OUTGOING_POLL_MS = 2000

const serverNow = () => Date.now() + serverClockOffset()
const expiresMs = (b: OpenBattle) => (b.expires_at ? new Date(b.expires_at).getTime() : Infinity)
const membri = (n: number) => `${n} ${n === 1 ? 'membru' : 'membri'}`

/** Ora serverului, la zi la fiecare `ms` (pentru countdown). */
function useServerNow(ms = 250) {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export function BattleInbox() {
  const { profile } = useSession()
  const { team } = useTeam()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const onBattle = pathname.startsWith('/battle')
  const { battles, refresh } = useOpenBattles(team?.id ?? null, profile?.id ?? null)
  const now = useServerNow()
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set())
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  // ── 2. intrarea automată într-un battle care a devenit activ ──
  const entered = useRef(new Set<string>())
  useEffect(() => {
    const active = battles.find((b) => b.status === 'active')
    if (!active || entered.current.has(active.id)) return
    entered.current.add(active.id)
    if (loadCurrentBattle()?.battleId !== active.id) saveCurrentBattle(currentFromOpen(active))
    if (!onBattle) navigate('/battle')
  }, [battles, onBattle, navigate])

  // ── 3. provocările trimise: refuz / expirare ──
  const outgoing = useRef(new Map<string, OpenBattle>())
  useEffect(() => {
    const seen = new Map(battles.filter((b) => b.my_side === 'a' && b.status === 'pending').map((b) => [b.id, b]))
    for (const [id, b] of outgoing.current) {
      if (seen.has(id) || battles.some((x) => x.id === id)) continue
      // a ieșit din listă fără să devină activ: refuzată sau expirată
      api
        .getBattle(id)
        .then((after) => {
          if (after.status !== 'declined') return
          const who = b.mode === 'solo' ? b.opponent.name : `Echipa ${b.opponent.name}`
          const expired = serverNow() >= expiresMs(b) - 1500
          setToast({
            id: Date.now(),
            tone: 'error',
            text: expired ? `Provocarea către ${b.opponent.name} a expirat.` : `${who} a refuzat provocarea.`,
          })
          if (!onBattle && loadCurrentBattle()?.battleId === id) saveCurrentBattle(null)
        })
        .catch(() => {})
    }
    outgoing.current = seen
  }, [battles, onBattle])

  // în afara ecranului Battle nu mai apelează nimeni battle_next: boții acceptă și provocarea expiră doar așa
  const pendingOutgoing = battles.find((b) => b.my_side === 'a' && b.status === 'pending')?.id ?? null
  useEffect(() => {
    if (!pendingOutgoing || onBattle) return
    const t = setInterval(() => {
      api.nextQuestion(pendingOutgoing).then(refresh, () => {})
    }, OUTGOING_POLL_MS)
    return () => clearInterval(t)
  }, [pendingOutgoing, onBattle, refresh])

  // ── 1. provocarea primită ──
  const incoming =
    battles.find((b) => b.my_side === 'b' && b.status === 'pending' && !dismissed.has(b.id) && expiresMs(b) > now) ?? null

  const dismiss = useCallback((id: string) => setDismissed((s) => new Set(s).add(id)), [])

  const onAccepted = useCallback(
    (b: OpenBattle) => {
      entered.current.add(b.id)
      saveCurrentBattle(currentFromOpen(b))
      dismiss(b.id)
      navigate('/battle')
      refresh()
    },
    [dismiss, navigate, refresh],
  )

  const onGone = useCallback(
    (b: OpenBattle, text: string) => {
      dismiss(b.id)
      setToast({ id: Date.now(), tone: 'error', text })
      refresh()
    },
    [dismiss, refresh],
  )

  return (
    <>
      {incoming && (
        <ChallengeModal
          key={incoming.id}
          battle={incoming}
          secondsLeft={Math.max(0, Math.ceil((expiresMs(incoming) - now) / 1000))}
          onAccepted={onAccepted}
          onDeclined={(b) => {
            dismiss(b.id)
            refresh()
          }}
          onGone={onGone}
        />
      )}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[1400]">
        <Toast msg={toast} onDone={clearToast} />
      </div>
    </>
  )
}

/** Provocarea primită: cine provoacă, cât mai are până expiră, Accept / Refuz. */
export function ChallengeModal({
  battle,
  secondsLeft,
  onAccepted,
  onDeclined,
  onGone,
}: {
  battle: OpenBattle
  secondsLeft: number
  onAccepted: (b: OpenBattle) => void
  onDeclined: (b: OpenBattle) => void
  onGone: (b: OpenBattle, text: string) => void
}) {
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const acceptRef = useRef<HTMLButtonElement>(null)
  const solo = battle.mode === 'solo'
  const o = battle.opponent
  const total = battle.expires_at ? PENDING_SECONDS : 0

  useEffect(() => {
    acceptRef.current?.focus()
  }, [])

  async function respond(accept: boolean) {
    setBusy(accept ? 'accept' : 'decline')
    setError(null)
    try {
      const after = await api.respond(battle.id, accept)
      if (accept) {
        if (after.status === 'active') onAccepted({ ...battle, ...after })
        else onGone(battle, 'Provocarea nu mai așteaptă un răspuns.')
      } else {
        onDeclined(battle)
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'BAD_INPUT') {
        onGone(battle, accept ? 'Provocarea a expirat între timp.' : 'Provocarea nu mai așteaptă un răspuns.')
        return
      }
      setError(e instanceof Error ? e.message : 'Nu am putut trimite răspunsul.')
      setBusy(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] flex items-end justify-center bg-black/55 px-4 pb-[max(env(safe-area-inset-bottom),16px)] sm:items-center">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="challenge-title"
        aria-describedby="challenge-desc challenge-game"
        className="w-full max-w-md rounded-[28px] bg-bg p-6 shadow-2xl ring-1 ring-line"
      >
        <div className="flex items-center gap-4">
          {solo ? (
            <Avatar name={o.name} url={o.avatar_url} size={56} />
          ) : (
            <span className="h-14 w-14 shrink-0 rounded-full" style={{ background: o.color }} aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            <div className="eyebrow">{solo ? 'Provocare 1 vs 1' : 'Provocare la battle'}</div>
            <h2 id="challenge-title" className="display mt-1 text-2xl font-semibold leading-tight">
              {solo ? `${o.name} te provoacă` : `Echipa ${o.name} vă provoacă`}
            </h2>
          </div>
        </div>

        <p id="challenge-desc" className="mt-4 text-muted">
          {solo ? '' : `${membri(o.size)} · `}
          {battle.total_q} întrebări, {questionSeconds(battle)} secunde fiecare.
        </p>
        <div id="challenge-game" className="mt-3 flex items-center gap-3 rounded-2xl bg-surface px-4 py-3">
          <span className="text-2xl leading-none" aria-hidden>
            {battleGame(battle).emoji}
          </span>
          <div className="min-w-0">
            <div className="text-sm text-muted">Jocul</div>
            <div className="font-semibold">{battleGame(battle).name}</div>
          </div>
        </div>

        <div className="mt-5" aria-live="off">
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-muted">Expiră în</span>
            <span className={`font-semibold tabular-nums ${secondsLeft <= 10 ? 'text-danger' : 'text-fg'}`}>
              {secondsLeft} s
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200 ease-linear"
              style={{ width: `${total ? Math.min(100, (secondsLeft / total) * 100) : 0}%` }}
            />
          </div>
        </div>

        <div className="mt-4">
          <ErrorText>{error}</ErrorText>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-3">
          <Button variant="secondary" loading={busy === 'decline'} disabled={!!busy} onClick={() => respond(false)}>
            Refuz
          </Button>
          <Button ref={acceptRef} loading={busy === 'accept'} disabled={!!busy} onClick={() => respond(true)}>
            Accept
          </Button>
        </div>
      </section>
    </div>
  )
}
