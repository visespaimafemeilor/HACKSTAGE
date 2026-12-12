// Clasamentul zilei: toți jucătorii din festival (toate grupele) care au jucat în ziua aceea, după puncte.
// De aici se aleg primii 3 câștigători ai zilei. Ziua e după ora României (festivalDay).
//
// Realtime nu ajută aici (battle_answers n-are politici RLS pentru client), deci polling: la 10 s pentru
// ziua de azi, o singură citire pentru zilele trecute.

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ErrorState, Skeleton } from '../../components/ui'
import { Icon } from '../../components/icons'
import { api } from '../../services/api'
import type { DailyLeaderboardEntry } from '../../types'
import { dayLabel, festivalDay, shiftDay } from './festivalDay'

const POLL_MS = 10_000
const MEDALS = [
  { color: '#E8B931', label: 'Locul 1' },
  { color: '#AEB4BF', label: 'Locul 2' },
  { color: '#C98A4B', label: 'Locul 3' },
]

function useDailyLeaderboard(day: string) {
  // rezultatul ține minte ziua lui: la schimbarea zilei, cel vechi nu se mai arată (fără reset în efect)
  const [state, setState] = useState<{ day: string; rows: DailyLeaderboardEntry[] | null; error: boolean } | null>(null)
  const live = day === festivalDay()

  useEffect(() => {
    let alive = true
    let inflight = false
    let loaded = false
    const tick = async () => {
      if (inflight || (loaded && document.hidden)) return
      inflight = true
      try {
        const rows = await api.getDailyLeaderboard(day)
        if (!alive) return
        loaded = true
        setState({ day, rows, error: false })
      } catch {
        if (alive) setState((s) => ({ day, rows: s?.day === day ? s.rows : null, error: true }))
      } finally {
        inflight = false
      }
    }
    void tick()
    const id = live ? window.setInterval(tick, POLL_MS) : undefined
    return () => {
      alive = false
      if (id) window.clearInterval(id)
    }
  }, [day, live])

  const current = state?.day === day ? state : null
  return { entries: current?.rows ?? null, error: current?.error ?? false, live }
}

export function DailyLeaderboardScreen() {
  const today = festivalDay()
  const [params, setParams] = useSearchParams()
  const asked = params.get('zi')
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today
  const { entries, error, live } = useDailyLeaderboard(day)
  const goTo = (d: string) => setParams(d === today ? {} : { zi: d }, { replace: true })

  const podium = entries?.slice(0, 3) ?? []
  const rest = entries?.filter((e) => e.rank > 3 && e.rank <= 50) ?? []
  const meBelow = entries?.find((e) => e.is_me && e.rank > 50)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <Link to="/battle" className="inline-flex min-h-11 items-center gap-1.5 self-start text-muted hover:text-fg">
          <Icon name="back" className="h-5 w-5" />
          Battle
        </Link>
        <h1 className="page-title">Clasamentul zilei</h1>
        <p className="text-muted">
          Tot festivalul, toate vârstele: punctele tale din battle-uri (pe echipe și 1 vs 1) în ziua aceea. Primii 3 la
          finalul zilei câștigă.
        </p>
      </header>

      <nav aria-label="Alege ziua" className="flex items-center justify-between gap-2 rounded-full bg-surface p-1">
        <button
          type="button"
          onClick={() => goTo(shiftDay(day, -1))}
          aria-label="Ziua de dinainte"
          className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Icon name="back" className="h-5 w-5" />
        </button>
        <span className="flex items-center gap-2 font-semibold first-letter:uppercase" aria-live="polite">
          {dayLabel(day, today)}
          {live && (
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <span className="live-dot" aria-hidden="true" />
              live
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => goTo(shiftDay(day, 1))}
          disabled={day >= today}
          aria-label="Ziua de după"
          className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <Icon name="back" className="h-5 w-5 rotate-180" />
        </button>
      </nav>

      {entries === null && !error ? (
        <div role="status" className="flex flex-col gap-2">
          <span className="sr-only">Se încarcă clasamentul zilei</span>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : error && entries === null ? (
        <ErrorState title="Nu am putut încărca clasamentul zilei." detail="Verifică conexiunea și încearcă din nou." />
      ) : entries && entries.length === 0 ? (
        <div className="rounded-[22px] bg-surface p-5 text-center">
          <Icon name="trophy" className="mx-auto h-8 w-8 text-muted" />
          <p className="mt-3 font-semibold">{live ? 'Nimeni n-a jucat încă azi.' : 'Nimeni n-a jucat în ziua asta.'}</p>
          {live && (
            <p className="mt-1 text-sm text-muted">Un battle acum te pune direct pe primul loc.</p>
          )}
        </div>
      ) : (
        <>
          <section aria-label="Primii 3" className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
              {live ? 'Primii 3 acum' : 'Câștigătorii zilei'}
            </h2>
            <ol className="flex flex-col gap-2">
              {podium.map((e) => (
                <PodiumRow key={e.user_id} entry={e} />
              ))}
            </ol>
          </section>

          {rest.length > 0 && (
            <section aria-label="Restul clasamentului">
              <ol className="flex flex-col gap-2">
                {rest.map((e) => (
                  <Row key={e.user_id} entry={e} />
                ))}
              </ol>
            </section>
          )}

          {meBelow && (
            <div className="border-t border-dashed border-line pt-2">
              <ol>
                <Row entry={meBelow} />
              </ol>
            </div>
          )}

          <p className="text-xs text-muted">
            La egalitate de puncte e înainte cine are mai multe răspunsuri corecte, apoi cine a ajuns primul la scor. Apar
            doar numele afișate, fără poze.
          </p>
        </>
      )}
    </div>
  )
}

function PodiumRow({ entry: e }: { entry: DailyLeaderboardEntry }) {
  const medal = MEDALS[e.rank - 1]
  return (
    <li
      aria-current={e.is_me || undefined}
      className={`flex items-center gap-4 rounded-[22px] p-4 ${e.is_me ? 'bg-accent text-on-accent' : 'bg-surface'}`}
    >
      <span
        className="display grid h-12 w-12 shrink-0 place-items-center rounded-full text-xl font-bold text-[#1d1d1b]"
        style={{ background: medal.color }}
        aria-label={medal.label}
      >
        {e.rank}
      </span>
      <span className="min-w-0 flex-1">
        <span className="display block truncate text-lg font-semibold">
          {e.name}
          {e.is_me && <span className="font-normal"> (tu)</span>}
        </span>
        <span className={`block text-sm ${e.is_me ? 'text-on-accent/75' : 'text-muted'}`}>
          {e.correct} corecte · {e.battles} {e.battles === 1 ? 'battle' : 'battle-uri'}
        </span>
      </span>
      <span className="display shrink-0 text-2xl font-bold tabular-nums">{e.points}</span>
    </li>
  )
}

function Row({ entry: e }: { entry: DailyLeaderboardEntry }) {
  return (
    <li
      aria-current={e.is_me || undefined}
      className={`flex min-h-14 items-center gap-3 rounded-2xl px-4 py-2 ${e.is_me ? 'bg-accent text-on-accent' : 'bg-surface'}`}
    >
      <span className={`w-7 shrink-0 text-right font-mono text-sm font-semibold tabular-nums ${e.is_me ? '' : 'text-muted'}`}>
        {e.rank}
      </span>
      <span className="display min-w-0 flex-1 truncate font-semibold">
        {e.name}
        {e.is_me && <span className="font-normal"> (tu)</span>}
      </span>
      <span className="display shrink-0 text-lg font-bold tabular-nums">{e.points}</span>
    </li>
  )
}

/** Legătura din ecranul Battle spre clasamentul zilei. */
export function DailyLeaderboardLink() {
  return (
    <Link
      to="/battle/azi"
      className="flex min-h-16 items-center gap-4 rounded-[22px] bg-surface p-4 hover:bg-surface-2"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent text-on-accent">
        <Icon name="trophy" className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Clasamentul zilei</span>
        <span className="block text-sm text-muted">Toți jucătorii de azi. Primii 3 câștigă.</span>
      </span>
      <Icon name="back" className="h-5 w-5 shrink-0 rotate-180 text-muted" />
    </Link>
  )
}
