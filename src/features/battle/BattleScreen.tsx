// Ecranul Battle (RT-03): lobby → provocare → 5 întrebări cu countdown → reveal → rezultat.

import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorState, ErrorText, LoadingBlock, Skeleton, Spinner } from '../../components/ui'
import { Icon } from '../../components/icons'
import { api } from '../../services/api'
import { load, save } from '../../services/mock-utils'
import type { Team, TeamMarker } from '../../types'
import { useTeam } from '../team/useTeam'
import { QUESTION_SECONDS, TOTAL_QUESTIONS } from './constants'
import { useBattle } from './useBattle'

/** battle-ul la care se uită ecranul, ca să-l regăsești dacă schimbi tabul */
const CURRENT_KEY = 'qu.currentBattle'

interface Opponent {
  team_id: string
  name: string
  color: string
  size: number
}
interface CurrentBattle {
  battleId: string
  opponent: Opponent
}

const LETTERS = ['A', 'B', 'C', 'D']
const membri = (n: number) => `${n} ${n === 1 ? 'membru' : 'membri'}`

export function BattleScreen() {
  const { team, loading } = useTeam()
  const [current, setCurrent] = useState<CurrentBattle | null>(() => load<CurrentBattle | null>(CURRENT_KEY, null))

  function open(c: CurrentBattle | null) {
    if (c) save(CURRENT_KEY, c)
    else localStorage.removeItem(CURRENT_KEY)
    setCurrent(c)
  }

  if (loading) return <LoadingBlock label="Se încarcă battle-ul" />

  if (!team) {
    return (
      <div className="flex flex-col gap-6">
        <header>
          <h1 className="page-title">Battle-urile se joacă pe echipe</h1>
          <p className="mt-2 text-muted">
            Când ai o echipă, poți provoca alte echipe din grupa ta la {TOTAL_QUESTIONS} întrebări de trivia, câte{' '}
            {QUESTION_SECONDS} secunde fiecare.
          </p>
        </header>
        <Link
          to="/team"
          className="inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-6 py-3 text-[15px] font-semibold text-on-accent hover:brightness-105"
        >
          Găsește o echipă
        </Link>
      </div>
    )
  }

  return current ? (
    <BattleRun key={current.battleId} team={team} current={current} onClose={() => open(null)} />
  ) : (
    <Lobby team={team} onStarted={open} />
  )
}

// ── lobby ────────────────────────────────────────────────────────────────

function Lobby({ team, onStarted }: { team: Team; onStarted: (c: CurrentBattle) => void }) {
  const [teams, setTeams] = useState<TeamMarker[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .getTeamMarkers()
      .then((list) => {
        if (!alive) return
        setTeams(list.filter((t) => t.team_id !== team.id))
        setLoadError(false)
      })
      .catch(() => alive && setLoadError(true))
    return () => {
      alive = false
    }
  }, [team.id, attempt])

  const retry = () => {
    setTeams(null)
    setLoadError(false)
    setAttempt((n) => n + 1)
  }

  async function challenge(t: TeamMarker) {
    setBusy(t.team_id)
    setError(null)
    try {
      const battle = await api.challenge(t.team_id)
      onStarted({ battleId: battle.id, opponent: { team_id: t.team_id, name: t.name, color: t.color, size: t.size } })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut trimite provocarea.')
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="page-title">Battle</h1>
        <p className="mt-2 text-muted">
          {TOTAL_QUESTIONS} întrebări de trivia, {QUESTION_SECONDS} secunde fiecare. Un răspuns corect dat repede aduce
          mai multe puncte decât unul dat în ultima secundă.
        </p>
      </header>

      <div className="flex items-center gap-4 rounded-[22px] bg-surface p-5">
        <span className="h-10 w-10 shrink-0 rounded-full" style={{ background: team.color }} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="eyebrow">Echipa ta</div>
          <div className="display truncate text-lg font-semibold">{team.name}</div>
          <div className="text-sm text-muted">{membri(team.members.length)}</div>
        </div>
        <p className="text-right">
          <span className="display block text-3xl font-bold tabular-nums leading-none">{team.score}</span>
          <span className="text-xs text-muted">puncte</span>
        </p>
      </div>

      <ErrorText>{error}</ErrorText>

      <section aria-labelledby="opponents-title" className="border-t border-line pt-5">
        <h2 id="opponents-title" className="text-xl font-semibold">
          Echipe pe care le poți provoca
        </h2>
        <p className="mt-1 text-sm text-muted">Doar echipe din grupa ta de vârstă, de la același festival.</p>
        <div className="mt-4">
          {teams === null && !loadError && (
            <div role="status" className="flex flex-col gap-4">
              <span className="sr-only">Se încarcă echipele</span>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-3/4" />
            </div>
          )}
          {loadError && (
            <ErrorState title="Nu am putut încărca echipele." detail="Verifică conexiunea și încearcă din nou." onRetry={retry} />
          )}
          {teams?.length === 0 && (
            <p className="text-sm text-muted">
              Nu e nicio altă echipă activă acum. Revino peste câteva minute, cozile se umplu repede înainte de concerte.
            </p>
          )}
          {teams && teams.length > 0 && (
            <ul className="flex flex-col divide-y divide-line">
              {teams.map((t) => (
                <li key={t.team_id} className="flex min-h-16 items-center gap-3">
                  <span className="h-8 w-8 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="display truncate font-semibold">{t.name}</div>
                    <div className="text-sm text-muted">{membri(t.size)}</div>
                  </div>
                  <Button
                    variant="secondary"
                    className="min-h-11 px-4 py-2"
                    loading={busy === t.team_id}
                    disabled={!!busy}
                    onClick={() => challenge(t)}
                    aria-label={`Provoacă echipa ${t.name}`}
                  >
                    Provoacă
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="text-xs text-muted">
        Scorul unei runde e media membrilor, deci o echipă de 2 are aceleași șanse ca una de 6.
      </p>
    </div>
  )
}

// ── battle în desfășurare ────────────────────────────────────────────────

function BattleRun({ team, current, onClose }: { team: Team; current: CurrentBattle; onClose: () => void }) {
  const { battle, phase, secondsLeft, question, seen, choices, answer, error } = useBattle(current.battleId)
  const opp = current.opponent

  if (!battle) {
    return (
      <div className="flex flex-col gap-4 pt-2">
        {error ? <ErrorText>{error}</ErrorText> : <LoadingBlock label="Se încarcă battle-ul" lines={2} />}
        {error && (
          <Button variant="secondary" onClick={onClose}>
            Înapoi în lobby
          </Button>
        )}
      </div>
    )
  }

  const mineIsA = battle.team_a === team.id
  const myScore = mineIsA ? battle.score_a : battle.score_b
  const oppScore = mineIsA ? battle.score_b : battle.score_a

  return (
    <div className="flex flex-col gap-5">
      <Scoreboard team={team} opp={opp} myScore={myScore} oppScore={oppScore} />

      {phase === 'waiting' && (
        <Centered>
          <Spinner className="h-8 w-8 text-accent-ink" />
          <h2 className="text-xl font-semibold">Provocare trimisă</h2>
          <p className="text-muted">Așteptăm ca echipa {opp.name} să accepte…</p>
        </Centered>
      )}

      {phase === 'declined' && (
        <Centered>
          <h2 className="text-xl font-semibold">Echipa {opp.name} a refuzat provocarea</h2>
          <p className="text-muted">Încearcă altă echipă.</p>
          <Button className="w-full" onClick={onClose}>
            Înapoi în lobby
          </Button>
        </Centered>
      )}

      {phase === 'intro' && (
        <Centered>
          <p className="text-muted">Provocare acceptată</p>
          <div className="display text-8xl font-bold tabular-nums" aria-live="polite">
            {secondsLeft}
          </div>
          <p className="text-muted">Prima întrebare începe imediat.</p>
        </Centered>
      )}

      {phase === 'question' && question && (
        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between text-sm text-muted">
            <span>
              Întrebarea {question.idx + 1} din {battle.total_q}
            </span>
            <span className={`font-semibold tabular-nums ${secondsLeft <= 5 ? 'text-danger' : 'text-fg'}`}>
              {secondsLeft} s<span className="sr-only"> rămase</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200 ease-linear"
              style={{ width: `${(secondsLeft / QUESTION_SECONDS) * 100}%` }}
            />
          </div>
          <h2 className="text-2xl font-semibold leading-snug tracking-tight">{question.text}</h2>
          <div className="flex flex-col gap-2">
            {question.options.map((o, i) => {
              const picked = choices[question.idx]
              const answered = picked !== undefined
              return (
                <button
                  key={i}
                  type="button"
                  disabled={answered}
                  onClick={() => answer(i)}
                  aria-pressed={picked === i}
                  className={`flex min-h-16 items-center gap-3 rounded-2xl px-4 text-left text-lg transition-colors ${
                    picked === i
                      ? 'bg-accent text-on-accent'
                      : answered
                        ? 'bg-surface opacity-50'
                        : 'bg-surface hover:bg-surface-2 active:bg-surface-2'
                  }`}
                >
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-mono text-sm font-semibold ${picked === i ? 'bg-on-accent/15' : 'bg-surface-2'}`}>
                    {LETTERS[i]}
                  </span>
                  {o}
                </button>
              )
            })}
          </div>
          {choices[question.idx] !== undefined && (
            <p role="status" className="text-center text-sm text-muted">
              Răspuns trimis. Vezi dacă e corect când expiră timpul.
            </p>
          )}
        </section>
      )}

      {phase === 'reveal' && battle.last_reveal && (
        <Reveal
          question={seen[battle.last_reveal.idx]}
          correct={battle.last_reveal.correct}
          picked={choices[battle.last_reveal.idx]}
          footer={`Următoarea întrebare în ${secondsLeft} s`}
        />
      )}

      {phase === 'result' && (
        <Result
          team={team}
          opp={opp}
          myScore={myScore}
          oppScore={oppScore}
          won={battle.winner === team.id}
          tie={battle.winner === null}
          onClose={onClose}
        />
      )}

      <ErrorText>{error}</ErrorText>
    </div>
  )
}

function Scoreboard({ team, opp, myScore, oppScore }: { team: Team; opp: Opponent; myScore: number; oppScore: number }) {
  return (
    <section aria-label="Scor" className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[22px] bg-surface p-5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: team.color }} aria-hidden />
          <span className="truncate text-sm text-muted">{team.name}</span>
        </div>
        <div className="display text-5xl font-bold tabular-nums leading-none mt-2">{myScore}</div>
      </div>
      <span className="text-xs font-medium uppercase tracking-wider text-muted">vs</span>
      <div className="min-w-0 text-right">
        <div className="flex items-center justify-end gap-2">
          <span className="truncate text-sm text-muted">{opp.name}</span>
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: opp.color }} aria-hidden />
        </div>
        <div className="display text-5xl font-bold tabular-nums leading-none mt-2">{oppScore}</div>
      </div>
    </section>
  )
}

function Reveal({
  question,
  correct,
  picked,
  footer,
}: {
  question?: { text: string; options: string[] }
  correct: number
  picked?: number
  footer: string
}) {
  const verdict = picked === undefined ? 'N-ai răspuns la timp' : picked === correct ? 'Corect' : 'Greșit'
  return (
    <section className="flex flex-col gap-3" aria-live="polite">
      <h2
        className={`text-center text-2xl font-semibold ${picked === correct ? 'text-ok' : picked === undefined ? 'text-muted' : 'text-danger'}`}
      >
        {verdict}
      </h2>
      {question && (
        <>
          <p className="text-center text-muted">{question.text}</p>
          <div className="flex flex-col gap-2">
            {question.options.map((o, i) => (
              <div
                key={i}
                className={`flex min-h-14 items-center gap-3 rounded-2xl px-4 ${
                  i === correct ? 'bg-ok/15 ring-1 ring-ok' : i === picked ? 'bg-danger/10 ring-1 ring-danger' : 'bg-surface opacity-50'
                }`}
              >
                <span className="w-5 font-mono font-semibold">{LETTERS[i]}</span>
                <span className="flex-1">{o}</span>
                {i === correct && <Icon name="check" className="h-5 w-5 text-ok" />}
                {i === picked && i !== correct && <Icon name="close" className="h-5 w-5 text-danger" />}
              </div>
            ))}
          </div>
        </>
      )}
      <p className="text-center text-sm text-muted">{footer}</p>
    </section>
  )
}

function Result({
  team,
  opp,
  myScore,
  oppScore,
  won,
  tie,
  onClose,
}: {
  team: Team
  opp: Opponent
  myScore: number
  oppScore: number
  won: boolean
  tie: boolean
  onClose: () => void
}) {
  return (
    <Centered>
      <span
        className={`grid h-16 w-16 place-items-center rounded-full ${won ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}
        aria-hidden
      >
        <Icon name={tie ? 'equal' : won ? 'trophy' : 'battle'} className="h-7 w-7" />
      </span>
      <h2 className="page-title">{tie ? 'Egalitate' : won ? 'Ați câștigat' : 'Ați pierdut'}</h2>
      <p className="text-muted">
        {tie ? `Același scor ca echipa ${opp.name}.` : won ? `Ați învins echipa ${opp.name}.` : `Echipa ${opp.name} a fost mai rapidă de data asta.`}
      </p>
      <p className="text-lg">
        <b className="tabular-nums">+{myScore}</b> puncte pentru {team.name}
      </p>
      <p className="text-sm tabular-nums text-muted">
        Scor final {myScore}–{oppScore}
      </p>
      <Button className="w-full" onClick={onClose}>
        Înapoi în lobby
      </Button>
    </Centered>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <section className="flex flex-col items-center gap-3 py-6 text-center">{children}</section>
}
