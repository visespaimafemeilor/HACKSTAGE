// Ecranul Battle (RT-03): lobby → provocare → 5 întrebări cu countdown → reveal → rezultat.

import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorText } from '../../components/ui'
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

export function BattleScreen() {
  const { team, loading } = useTeam()
  const [current, setCurrent] = useState<CurrentBattle | null>(() => load<CurrentBattle | null>(CURRENT_KEY, null))

  function open(c: CurrentBattle | null) {
    if (c) save(CURRENT_KEY, c)
    else localStorage.removeItem(CURRENT_KEY)
    setCurrent(c)
  }

  if (loading) return <p className="pt-10 text-center text-muted">Se încarcă…</p>

  if (!team) {
    return (
      <div className="flex flex-col items-center gap-3 pt-8 text-center">
        <div className="grid h-20 w-20 place-items-center rounded-full bg-surface-2 text-4xl" aria-hidden>
          ⚡
        </div>
        <h1 className="text-2xl font-bold">Battle-urile se joacă pe echipe</h1>
        <p className="text-muted">Intră într-o echipă și apoi provoacă alte echipe din coadă la trivia.</p>
        <Link to="/team" className="mt-2 w-full rounded-2xl bg-accent px-5 py-3 font-semibold">
          Găsește echipă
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
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .getTeamMarkers()
      .then((list) => setTeams(list.filter((t) => t.team_id !== team.id)))
      .catch(() => setTeams([]))
  }, [team.id])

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
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-bold">Battle</h1>
        <p className="text-muted">
          Provoacă o echipă la {TOTAL_QUESTIONS} întrebări de trivia. Răspunsurile corecte și rapide aduc mai multe
          puncte.
        </p>
      </header>

      <section className="flex items-center gap-3 rounded-3xl bg-surface p-4">
        <span className="h-10 w-10 shrink-0 rounded-2xl" style={{ background: team.color }} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{team.name}</div>
          <div className="text-sm text-muted">echipa ta · {team.members.length} membri</div>
        </div>
        <div className="text-right">
          <div className="text-xl font-black">{team.score}</div>
          <div className="text-xs text-muted">puncte</div>
        </div>
      </section>

      <ErrorText>{error}</ErrorText>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Echipe din grupa ta</h2>
        {teams === null && <p className="text-muted">Se încarcă echipele…</p>}
        {teams?.length === 0 && <p className="text-muted">Nu e încă nicio altă echipă de provocat.</p>}
        {teams?.map((t) => (
          <div key={t.team_id} className="flex items-center gap-3 rounded-3xl bg-surface p-3 pl-4">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{t.name}</div>
              <div className="text-sm text-muted">{t.size} membri</div>
            </div>
            <Button className="min-h-11 px-4 py-2" loading={busy === t.team_id} disabled={!!busy} onClick={() => challenge(t)}>
              Provoacă
            </Button>
          </div>
        ))}
      </section>

      <p className="text-center text-xs text-muted">
        Scorul unei runde e media membrilor, deci o echipă mică are aceleași șanse ca una mare.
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
      <div className="flex flex-col gap-4 pt-10 text-center">
        {error ? <ErrorText>{error}</ErrorText> : <p className="text-muted">Se încarcă battle-ul…</p>}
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
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-line border-t-accent" aria-hidden />
          <h2 className="text-xl font-bold">Provocare trimisă</h2>
          <p className="text-muted">Așteptăm ca echipa {opp.name} să accepte…</p>
        </Centered>
      )}

      {phase === 'declined' && (
        <Centered>
          <h2 className="text-xl font-bold">Echipa {opp.name} a refuzat provocarea</h2>
          <p className="text-muted">Încearcă altă echipă.</p>
          <Button className="w-full" onClick={onClose}>
            Înapoi în lobby
          </Button>
        </Centered>
      )}

      {phase === 'intro' && (
        <Centered>
          <p className="text-muted">Provocare acceptată!</p>
          <div className="text-7xl font-black tabular-nums">{secondsLeft}</div>
          <p className="text-muted">Prima întrebare începe imediat.</p>
        </Centered>
      )}

      {phase === 'question' && question && (
        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between text-sm text-muted">
            <span>
              Întrebarea {question.idx + 1} din {battle.total_q}
            </span>
            <span className={`font-bold tabular-nums ${secondsLeft <= 5 ? 'text-danger' : 'text-white'}`}>{secondsLeft} s</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200 ease-linear"
              style={{ width: `${(secondsLeft / QUESTION_SECONDS) * 100}%` }}
            />
          </div>
          <h2 className="text-2xl font-bold leading-snug">{question.text}</h2>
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
                  className={`flex min-h-14 items-center gap-3 rounded-2xl border px-4 text-left text-lg transition ${
                    picked === i
                      ? 'border-accent bg-accent/20'
                      : answered
                        ? 'border-line bg-surface opacity-50'
                        : 'border-line bg-surface active:bg-surface-2'
                  }`}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-bold">
                    {LETTERS[i]}
                  </span>
                  {o}
                </button>
              )
            })}
          </div>
          {choices[question.idx] !== undefined && (
            <p className="text-center text-sm text-muted">Răspuns trimis. Rezultatul apare la finalul rundei.</p>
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
    <section className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-3xl bg-surface p-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: team.color }} aria-hidden />
          <span className="truncate text-sm text-muted">{team.name}</span>
        </div>
        <div className="text-3xl font-black tabular-nums">{myScore}</div>
      </div>
      <span className="text-sm font-bold text-muted">VS</span>
      <div className="min-w-0 text-right">
        <div className="flex items-center justify-end gap-2">
          <span className="truncate text-sm text-muted">{opp.name}</span>
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: opp.color }} aria-hidden />
        </div>
        <div className="text-3xl font-black tabular-nums">{oppScore}</div>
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
  const verdict = picked === undefined ? 'N-ai răspuns la timp' : picked === correct ? 'Corect!' : 'Greșit'
  return (
    <section className="flex flex-col gap-3">
      <h2
        className={`text-center text-2xl font-black ${picked === correct ? 'text-ok' : picked === undefined ? 'text-muted' : 'text-danger'}`}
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
                className={`flex min-h-12 items-center gap-3 rounded-2xl border px-4 ${
                  i === correct ? 'border-ok bg-ok/15' : i === picked ? 'border-danger bg-danger/10' : 'border-line opacity-50'
                }`}
              >
                <span className="w-5 font-bold">{LETTERS[i]}</span>
                {o}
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
      <div className="text-6xl" aria-hidden>
        {tie ? '🤝' : won ? '🏆' : '💪'}
      </div>
      <h2 className="text-3xl font-black">{tie ? 'Egalitate!' : won ? 'Ați câștigat!' : 'Ați pierdut'}</h2>
      <p className="text-muted">
        {tie ? `Același scor ca echipa ${opp.name}.` : won ? `Ați învins echipa ${opp.name}.` : `Echipa ${opp.name} a fost mai rapidă de data asta.`}
      </p>
      <p className="rounded-2xl bg-surface px-4 py-3">
        <b>+{myScore}</b> puncte pentru {team.name}
      </p>
      <p className="text-xs text-muted">
        Scor final: {myScore} – {oppScore}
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
