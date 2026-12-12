// Ecranul Battle (RT-03): lobby → provocare → 5 întrebări cu countdown → reveal → rezultat.
// Două moduri: pe echipe (echipă contra echipă) și 1 vs 1 (jucătorii solo de pe hartă).

import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorText } from '../../components/ui'
import { api } from '../../services/api'
import type { PlayerMarker, Team, TeamMarker } from '../../types'
import { useTeam } from '../team/useTeam'
import { useSession } from '../user/session'
import { Avatar } from '../user/Avatar'
import {
  loadCurrentBattle,
  saveCurrentBattle,
  startSoloBattle,
  type CurrentBattle,
  type Opponent,
} from './currentBattle'
import { QUESTION_SECONDS, TOTAL_QUESTIONS } from './constants'
import { useBattle } from './useBattle'

/** Partea ta din scoreboard: echipa ta sau, la 1 vs 1, tu. */
interface Side {
  name: string
  color: string
  /** 1 vs 1: poza ta, dacă ai */
  avatar?: string | null
}

const LETTERS = ['A', 'B', 'C', 'D']

export function BattleScreen() {
  const { team, loading } = useTeam()
  const { profile } = useSession()
  const [current, setCurrent] = useState<CurrentBattle | null>(() => loadCurrentBattle())

  function open(c: CurrentBattle | null) {
    saveCurrentBattle(c)
    setCurrent(c)
  }

  if (loading || !profile) return <p className="pt-10 text-center text-muted">Se încarcă…</p>

  // un battle pe echipe pornit înainte să ieși din echipă nu mai are cu cine continua
  if (current && current.opponent.mode === 'team' && !team) {
    saveCurrentBattle(null)
    return <Lobby team={null} minor={profile.age_group === '14_15'} onStarted={open} />
  }

  if (current) {
    const solo = current.opponent.mode === 'solo'
    const mySideId = solo ? profile.id : team!.id
    const me: Side = solo
      ? { name: 'Tu', color: '#ffffff', avatar: profile.avatar_url ?? null }
      : { name: team!.name, color: team!.color }
    return <BattleRun key={current.battleId} me={me} mySideId={mySideId} current={current} onClose={() => open(null)} />
  }

  return <Lobby team={team} minor={profile.age_group === '14_15'} onStarted={open} />
}

// ── lobby ────────────────────────────────────────────────────────────────

type Mode = 'team' | 'solo'

function Lobby({
  team,
  minor,
  onStarted,
}: {
  team: Team | null
  minor: boolean
  onStarted: (c: CurrentBattle) => void
}) {
  // fără echipă se poate juca doar 1 vs 1
  const [mode, setMode] = useState<Mode>(team ? 'team' : 'solo')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(id: string, start: () => Promise<CurrentBattle>) {
    setBusy(id)
    setError(null)
    try {
      onStarted(await start())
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
          {TOTAL_QUESTIONS} întrebări de trivia. Răspunsurile corecte și rapide aduc mai multe puncte.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1" role="tablist">
        {(['team', 'solo'] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m)
              setError(null)
            }}
            className={`min-h-11 rounded-xl font-semibold ${mode === m ? 'bg-accent text-white' : 'text-muted'}`}
          >
            {m === 'team' ? 'Pe echipe' : '1 vs 1'}
          </button>
        ))}
      </div>

      <ErrorText>{error}</ErrorText>

      {mode === 'team' ? (
        team ? (
          <TeamLobby team={team} busy={busy} onChallenge={(t) => run(t.team_id, () => challengeTeam(t))} />
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-surface p-5 text-center">
            <div className="text-4xl" aria-hidden>
              ⚡
            </div>
            <h2 className="text-lg font-bold">Ai nevoie de o echipă</h2>
            <p className="text-muted">Intră într-o echipă ca să provoci alte echipe, sau joacă 1 vs 1.</p>
            <Link to="/team" className="w-full rounded-2xl bg-accent px-5 py-3 font-semibold">
              Găsește echipă
            </Link>
          </div>
        )
      ) : (
        <SoloLobby minor={minor} busy={busy} onChallenge={(p) => run(p.user_id, () => startSoloBattle(p))} />
      )}
    </div>
  )
}

async function challengeTeam(t: TeamMarker): Promise<CurrentBattle> {
  const battle = await api.challenge(t.team_id)
  return { battleId: battle.id, opponent: { id: t.team_id, name: t.name, color: t.color, size: t.size, mode: 'team' } }
}

function TeamLobby({ team, busy, onChallenge }: { team: Team; busy: string | null; onChallenge: (t: TeamMarker) => void }) {
  const [teams, setTeams] = useState<TeamMarker[] | null>(null)

  useEffect(() => {
    api
      .getTeamMarkers()
      .then((list) => setTeams(list.filter((t) => t.team_id !== team.id)))
      .catch(() => setTeams([]))
  }, [team.id])

  return (
    <>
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
            <Button className="min-h-11 px-4 py-2" loading={busy === t.team_id} disabled={!!busy} onClick={() => onChallenge(t)}>
              Provoacă
            </Button>
          </div>
        ))}
      </section>

      <p className="text-center text-xs text-muted">
        Scorul unei runde e media membrilor, deci o echipă mică are aceleași șanse ca una mare.
      </p>
    </>
  )
}

function SoloLobby({ minor, busy, onChallenge }: { minor: boolean; busy: string | null; onChallenge: (p: PlayerMarker) => void }) {
  const [players, setPlayers] = useState<PlayerMarker[] | null>(null)

  useEffect(() => {
    if (minor) return
    api
      .getPlayerMarkers()
      .then(setPlayers)
      .catch(() => setPlayers([]))
  }, [minor])

  if (minor) {
    return <p className="rounded-3xl bg-surface p-5 text-center text-muted">1 vs 1 cu jucători din coadă e disponibil de la 16 ani.</p>
  }

  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Jucători solo din grupa ta</h2>
        {players === null && <p className="text-muted">Se încarcă jucătorii…</p>}
        {players?.length === 0 && <p className="text-muted">Nu e încă niciun jucător solo de provocat.</p>}
        {players?.map((p) => (
          <div key={p.user_id} className="flex items-center gap-3 rounded-3xl bg-surface p-3 pl-4">
            <Avatar name={p.name} url={p.avatar_url} size={40} className="border-2 border-accent" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{p.name}</div>
              <div className="text-sm text-muted">
                {p.common > 0 ? `${p.common} ${p.common === 1 ? 'artist comun' : 'artiști comuni'}` : 'niciun artist comun'}
              </div>
            </div>
            <Button className="min-h-11 px-4 py-2" loading={busy === p.user_id} disabled={!!busy} onClick={() => onChallenge(p)}>
              Provoacă
            </Button>
          </div>
        ))}
      </section>

      <p className="text-center text-xs text-muted">
        1 vs 1 nu intră în scorul echipei.
      </p>
    </>
  )
}

// ── battle în desfășurare ────────────────────────────────────────────────

function BattleRun({ me, mySideId, current, onClose }: { me: Side; mySideId: string; current: CurrentBattle; onClose: () => void }) {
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

  const mineIsA = battle.team_a === mySideId
  const solo = opp.mode === 'solo'
  const oppTitle = solo ? opp.name : `echipa ${opp.name}`
  const myScore = mineIsA ? battle.score_a : battle.score_b
  const oppScore = mineIsA ? battle.score_b : battle.score_a

  return (
    <div className="flex flex-col gap-5">
      <Scoreboard me={me} opp={opp} myScore={myScore} oppScore={oppScore} />

      {phase === 'waiting' && (
        <Centered>
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-line border-t-accent" aria-hidden />
          <h2 className="text-xl font-bold">Provocare trimisă</h2>
          <p className="text-muted">Așteptăm ca {oppTitle} să accepte…</p>
        </Centered>
      )}

      {phase === 'declined' && (
        <Centered>
          <h2 className="text-xl font-bold">{solo ? opp.name : `Echipa ${opp.name}`} a refuzat provocarea</h2>
          <p className="text-muted">{solo ? 'Încearcă alt jucător.' : 'Încearcă altă echipă.'}</p>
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
          me={me}
          opp={opp}
          myScore={myScore}
          oppScore={oppScore}
          won={battle.winner === mySideId}
          tie={battle.winner === null}
          onClose={onClose}
        />
      )}

      <ErrorText>{error}</ErrorText>
    </div>
  )
}

function Scoreboard({ me, opp, myScore, oppScore }: { me: Side; opp: Opponent; myScore: number; oppScore: number }) {
  return (
    <section className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-3xl bg-surface p-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {opp.mode === 'solo' ? (
            <Avatar name={me.name} url={me.avatar} size={24} />
          ) : (
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: me.color }} aria-hidden />
          )}
          <span className="truncate text-sm text-muted">{me.name}</span>
        </div>
        <div className="text-3xl font-black tabular-nums">{myScore}</div>
      </div>
      <span className="text-sm font-bold text-muted">VS</span>
      <div className="min-w-0 text-right">
        <div className="flex items-center justify-end gap-2">
          <span className="truncate text-sm text-muted">{opp.name}</span>
          {opp.mode === 'solo' ? (
            <Avatar name={opp.name} url={opp.avatar} size={24} />
          ) : (
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: opp.color }} aria-hidden />
          )}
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
  me,
  opp,
  myScore,
  oppScore,
  won,
  tie,
  onClose,
}: {
  me: Side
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
      {opp.mode === 'solo' ? (
        <>
          <h2 className="text-3xl font-black">{tie ? 'Egalitate!' : won ? 'Ai câștigat!' : 'Ai pierdut'}</h2>
          <p className="text-muted">
            {tie ? `Același scor ca ${opp.name}.` : won ? `L-ai învins pe ${opp.name}.` : `${opp.name} a fost mai rapid de data asta.`}
          </p>
        </>
      ) : (
        <>
          <h2 className="text-3xl font-black">{tie ? 'Egalitate!' : won ? 'Ați câștigat!' : 'Ați pierdut'}</h2>
          <p className="text-muted">
            {tie ? `Același scor ca echipa ${opp.name}.` : won ? `Ați învins echipa ${opp.name}.` : `Echipa ${opp.name} a fost mai rapidă de data asta.`}
          </p>
          <p className="rounded-2xl bg-surface px-4 py-3">
            <b>+{myScore}</b> puncte pentru {me.name}
          </p>
        </>
      )}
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
