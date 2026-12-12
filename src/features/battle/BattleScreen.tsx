// Ecranul Battle (RT-03): lobby → provocare → 5 întrebări cu countdown → reveal → rezultat.
// Două moduri: pe echipe (echipă contra echipă) și 1 vs 1 (jucătorii solo de pe hartă).
// Trei jocuri (games.ts): Trivia (implicit), Emoji și Poze („Ghicește artistul”: o porțiune din fața unui
// artist din line-up, deasupra celor 4 variante).

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorState, ErrorText, LoadingBlock, Skeleton, Spinner } from '../../components/ui'
import { Icon } from '../../components/icons'
import { api } from '../../services/api'
import type { BattleGame, BattleSettings, FestivalId, Friend, PlayerMarker, Team, TeamMarker } from '../../types'
import { useTeam } from '../team/useTeam'
import { useSession } from '../user/session'
import { Avatar } from '../user/Avatar'
import { serverClockOffset } from '../../lib/supabase'
import {
  CURRENT_EVENT,
  loadBattleSettings,
  loadCurrentBattle,
  saveBattleSettings,
  saveCurrentBattle,
  startSoloBattle,
  type SoloOpponent,
  type CurrentBattle,
  type Opponent,
} from './currentBattle'
import { PENDING_SECONDS, QUESTION_COUNT_OPTIONS, QUESTION_SECONDS_OPTIONS, questionSeconds } from './constants'
import { DailyLeaderboardLink } from './DailyLeaderboard'
import { BATTLE_GAMES, DEFAULT_GAME, battleGame } from './games'
import { Leaderboard } from './Leaderboard'
import { useBattle } from './useBattle'

/** Partea ta din scoreboard: echipa ta sau, la 1 vs 1, tu. */
interface Side {
  name: string
  color: string
  /** 1 vs 1: poza ta, dacă ai */
  avatar?: string | null
}

const LETTERS = ['A', 'B', 'C', 'D']
const membri = (n: number) => `${n} ${n === 1 ? 'membru' : 'membri'}`

export function BattleScreen() {
  const { team, loading } = useTeam()
  const { profile } = useSession()
  const [current, setCurrent] = useState<CurrentBattle | null>(() => loadCurrentBattle())

  function open(c: CurrentBattle | null) {
    saveCurrentBattle(c)
    setCurrent(c)
  }

  // battle-ul curent se poate schimba și din afara ecranului (provocare acceptată în ChallengeModal,
  // battle pornit de un coleg de echipă)
  useEffect(() => {
    const onChange = () => setCurrent(loadCurrentBattle())
    window.addEventListener(CURRENT_EVENT, onChange)
    return () => window.removeEventListener(CURRENT_EVENT, onChange)
  }, [])

  if (loading || !profile) return <LoadingBlock label="Se încarcă battle-ul" />

  // un battle pe echipe pornit înainte să ieși din echipă nu mai are cu cine continua
  if (current && current.opponent.mode === 'team' && !team) {
    saveCurrentBattle(null)
    return <Lobby team={null} minor={profile.age_group === '14_15'} festival={profile.festival_id} onStarted={open} />
  }

  if (current) {
    const solo = current.opponent.mode === 'solo'
    const mySideId = solo ? profile.id : team!.id
    const me: Side = solo
      ? { name: 'Tu', color: '#ffffff', avatar: profile.avatar_url ?? null }
      : { name: team!.name, color: team!.color }
    return <BattleRun key={current.battleId} me={me} mySideId={mySideId} current={current} onClose={() => open(null)} />
  }

  return <Lobby team={team} minor={profile.age_group === '14_15'} festival={profile.festival_id} onStarted={open} />
}

// ── lobby ────────────────────────────────────────────────────────────────

type Mode = 'team' | 'solo'

function Lobby({
  team,
  minor,
  festival,
  onStarted,
}: {
  team: Team | null
  minor: boolean
  festival: FestivalId
  onStarted: (c: CurrentBattle) => void
}) {
  // fără echipă se poate juca doar 1 vs 1
  const [mode, setMode] = useState<Mode>(team ? 'team' : 'solo')
  const [settings, setSettings] = useState<BattleSettings>(loadBattleSettings)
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
    <div className="flex flex-col gap-7">
      <header>
        <h1 className="page-title">Battle</h1>
        <p className="mt-2 text-muted">
          Alegi jocul (trivia, ghicește piesa după emoji sau ghicește artistul din poză) și provoci o echipă sau un jucător. Un răspuns corect
          dat repede aduce mai multe puncte decât unul dat în ultima secundă. Runda se încheie când au răspuns toți
          sau când expiră timpul.
        </p>
      </header>

      <SettingsPicker
        value={settings}
        onChange={(s) => {
          setSettings(s)
          saveBattleSettings(s)
        }}
      />

      <div className="grid grid-cols-2 gap-1 rounded-full bg-surface p-1" role="tablist" aria-label="Mod de joc">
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
            className={`min-h-11 rounded-full font-semibold transition-colors ${mode === m ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}
          >
            {m === 'team' ? 'Pe echipe' : '1 vs 1'}
          </button>
        ))}
      </div>

      <ErrorText>{error}</ErrorText>

      {mode === 'team' ? (
        team ? (
          <TeamLobby team={team} busy={busy} onChallenge={(t) => run(t.team_id, () => challengeTeam(t, settings))} />
        ) : (
          <div className="flex flex-col gap-4 rounded-[22px] bg-surface p-5">
            <div>
              <h2 className="text-xl font-semibold">Ai nevoie de o echipă</h2>
              <p className="mt-1 text-muted">Intră într-o echipă ca să provoci alte echipe, sau joacă 1 vs 1 de unul singur.</p>
            </div>
            <Link
              to="/team"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-6 py-3 text-[15px] font-semibold text-on-accent hover:brightness-105"
            >
              Găsește o echipă
            </Link>
          </div>
        )
      ) : (
        <SoloLobby minor={minor} busy={busy} onChallenge={(p) => run(p.user_id, () => startSoloBattle(p, settings))} />
      )}

      <DailyLeaderboardLink />

      <Leaderboard festival={festival} myTeamId={team?.id ?? null} />
    </div>
  )
}

/** Cine provoacă alege jocul, câte întrebări are battle-ul și câte secunde are fiecare. */
function SettingsPicker({ value, onChange }: { value: BattleSettings; onChange: (s: BattleSettings) => void }) {
  return (
    <section aria-label="Setările provocării" className="flex flex-col gap-4 rounded-[22px] bg-surface p-5">
      <div>
        <h2 className="text-lg font-semibold">Setările provocării</h2>
        <p className="mt-1 text-sm text-muted">Le alegi tu, cel care provoacă. Adversarul le vede înainte să accepte.</p>
      </div>
      <GamePicker value={value.game ?? DEFAULT_GAME} onChange={(game) => onChange({ ...value, game })} />
      <Segmented
        label="Întrebări"
        options={QUESTION_COUNT_OPTIONS}
        value={value.total}
        format={(n) => String(n)}
        onChange={(total) => onChange({ ...value, total })}
      />
      <Segmented
        label="Timp pe întrebare"
        options={QUESTION_SECONDS_OPTIONS}
        value={value.seconds}
        format={(n) => `${n} s`}
        onChange={(seconds) => onChange({ ...value, seconds })}
      />
    </section>
  )
}

/**
 * Jocul battle-ului: câte un card pe joc (emoji + nume), iar dedesubt ce faci în jocul ales. Cu trei jocuri,
 * descrierile nu mai încap în carduri pe un telefon.
 */
function GamePicker({ value, onChange }: { value: BattleGame; onChange: (g: BattleGame) => void }) {
  return (
    <div role="radiogroup" aria-label="Jocul" className="flex flex-col gap-2">
      <span className="text-sm text-muted">Jocul</span>
      <div className="grid grid-cols-3 gap-2">
        {BATTLE_GAMES.map((g) => {
          const on = value === g.id
          return (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={g.name}
              aria-description={g.description}
              onClick={() => onChange(g.id)}
              className={`flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl p-2 text-center transition-colors ${on ? 'bg-accent text-on-accent' : 'bg-bg text-fg hover:bg-surface-2'}`}
            >
              <span className="text-2xl leading-none" aria-hidden>
                {g.emoji}
              </span>
              <span className="font-semibold">{g.label}</span>
            </button>
          )
        })}
      </div>
      <p className="text-xs leading-snug text-muted">
        <b className="font-semibold text-fg">{battleGame(value).name}</b>: {battleGame(value).description}
      </p>
    </div>
  )
}

function Segmented({
  label,
  options,
  value,
  format,
  onChange,
}: {
  label: string
  options: readonly number[]
  value: number
  format: (n: number) => string
  onChange: (n: number) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      <span className="text-sm text-muted">{label}</span>
      <div className="grid grid-cols-4 gap-1 rounded-full bg-bg p-1">
        {options.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            onClick={() => onChange(n)}
            className={`min-h-11 rounded-full font-semibold tabular-nums transition-colors ${value === n ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}
          >
            {format(n)}
          </button>
        ))}
      </div>
    </div>
  )
}

async function challengeTeam(t: TeamMarker, settings: BattleSettings): Promise<CurrentBattle> {
  const battle = await api.challenge(t.team_id, settings)
  return {
    battleId: battle.id,
    sentAt: Date.now() + serverClockOffset(),
    opponent: { id: t.team_id, name: t.name, color: t.color, size: t.size, mode: 'team' },
  }
}

function TeamLobby({ team, busy, onChallenge }: { team: Team; busy: string | null; onChallenge: (t: TeamMarker) => void }) {
  const [teams, setTeams] = useState<TeamMarker[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)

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

  return (
    <>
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

      <OpponentList
        title="Echipe pe care le poți provoca"
        description="Doar echipe din grupa ta de vârstă, de la același festival."
        loading={teams === null && !loadError}
        error={loadError ? { title: 'Nu am putut încărca echipele.', onRetry: retry } : null}
        empty={teams?.length === 0 ? 'Nu e nicio altă echipă activă acum. Revino peste câteva minute, cozile se umplu repede înainte de concerte.' : null}
      >
        {teams?.map((t) => (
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
              onClick={() => onChallenge(t)}
              aria-label={`Provoacă echipa ${t.name}`}
            >
              Provoacă
            </Button>
          </li>
        ))}
      </OpponentList>

      <p className="text-xs text-muted">
        Scorul unei runde e media membrilor, deci o echipă de 2 are aceleași șanse ca una de 6.
      </p>
    </>
  )
}

/** Lista de adversari (echipe sau jucători) cu stările de încărcare, eroare și gol. */
function OpponentList({
  title,
  description,
  loading,
  error,
  empty,
  children,
}: {
  title: string
  description: string
  loading: boolean
  error: { title: string; onRetry: () => void } | null
  empty: string | null
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="border-t border-line pt-6">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted">{description}</p>
      <div className="mt-4">
        {loading && (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">Se încarcă lista</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-3/4" />
          </div>
        )}
        {error && <ErrorState title={error.title} detail="Verifică conexiunea și încearcă din nou." onRetry={error.onRetry} />}
        {empty && <p className="text-sm text-muted">{empty}</p>}
        <ul className="flex flex-col divide-y divide-line">{children}</ul>
      </div>
    </section>
  )
}

function SoloLobby({ minor, busy, onChallenge }: { minor: boolean; busy: string | null; onChallenge: (p: SoloOpponent) => void }) {
  const [players, setPlayers] = useState<PlayerMarker[] | null>(null)
  // prietenii: oriunde ar fi (în echipă, ghost, în afara cozilor), deci nu apar neapărat pe hartă
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (minor) return
    let alive = true
    api
      .getPlayerMarkers()
      .then((list) => {
        if (!alive) return
        setPlayers(list)
        setLoadError(false)
      })
      .catch(() => alive && setLoadError(true))
    api
      .getFriends()
      .then((list) => alive && setFriends(list))
      .catch(() => alive && setFriends([]))
    return () => {
      alive = false
    }
  }, [minor, attempt])

  if (minor) {
    return (
      <p className="rounded-[22px] bg-surface p-5 text-muted">
        1 vs 1 cu jucători din coadă e disponibil de la 16 ani. Până atunci poți juca pe echipe.
      </p>
    )
  }

  const friendIds = new Set((friends ?? []).map((f) => f.user_id))
  const strangers = players?.filter((p) => !friendIds.has(p.user_id))

  const retry = () => {
    setPlayers(null)
    setFriends(null)
    setLoadError(false)
    setAttempt((n) => n + 1)
  }

  return (
    <>
      {friends && friends.length > 0 && (
        <OpponentList
          title="Prietenii tăi"
          description="Îi poți provoca oriunde ar fi: în echipă, la altă coadă sau ascunși de pe hartă."
          loading={false}
          error={null}
          empty={null}
        >
          {friends.map((f) => (
            <li key={f.user_id} className="flex min-h-16 items-center gap-3">
              <Avatar name={f.display_name} size={40} />
              <div className="min-w-0 flex-1">
                <div className="display truncate font-semibold">{f.display_name}</div>
                <div className="text-sm text-muted">Prieten pe QueueUp</div>
              </div>
              <Button
                variant="secondary"
                className="min-h-11 px-4 py-2"
                loading={busy === f.user_id}
                disabled={!!busy}
                onClick={() => onChallenge({ user_id: f.user_id, name: f.display_name, avatar_url: null })}
                aria-label={`Provoacă pe ${f.display_name}`}
              >
                Provoacă
              </Button>
            </li>
          ))}
        </OpponentList>
      )}
      <OpponentList
        title="Jucători solo din grupa ta"
        description="Oameni de la cozi care joacă fără echipă. Nu intră în scorul echipei."
        loading={players === null && !loadError}
        error={loadError ? { title: 'Nu am putut încărca jucătorii.', onRetry: retry } : null}
        empty={strangers?.length === 0 ? 'Nu e niciun jucător solo activ acum. Revino peste câteva minute.' : null}
      >
        {strangers?.map((p) => (
          <li key={p.user_id} className="flex min-h-16 items-center gap-3">
            <Avatar name={p.name} url={p.avatar_url} size={40} />
            <div className="min-w-0 flex-1">
              <div className="display truncate font-semibold">{p.name}</div>
              <div className="text-sm text-muted">
                {p.common > 0 ? `${p.common} ${p.common === 1 ? 'artist comun' : 'artiști comuni'}` : 'niciun artist comun'}
              </div>
            </div>
            <Button
              variant="secondary"
              className="min-h-11 px-4 py-2"
              loading={busy === p.user_id}
              disabled={!!busy}
              onClick={() => onChallenge(p)}
              aria-label={`Provoacă pe ${p.name}`}
            >
              Provoacă
            </Button>
          </li>
        ))}
      </OpponentList>
    </>
  )
}

// ── battle în desfășurare ────────────────────────────────────────────────

function BattleRun({ me, mySideId, current, onClose }: { me: Side; mySideId: string; current: CurrentBattle; onClose: () => void }) {
  const { battle, phase, secondsLeft, now, question, seen, choices, answer, error } = useBattle(current.battleId)
  const game = battleGame(battle)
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
          <Spinner className="h-8 w-8 text-accent-ink" />
          <h2 className="text-2xl font-semibold">Provocare trimisă</h2>
          <p className="text-muted">Așteptăm ca {oppTitle} să accepte…</p>
          <p className="text-sm text-muted">
            {game.emoji} {game.name} · {battle.total_q} întrebări
          </p>
        </Centered>
      )}

      {phase === 'declined' && (
        <Centered>
          <h2 className="text-2xl font-semibold">
            {current.sentAt !== undefined && now - current.sentAt >= PENDING_SECONDS * 1000 - 1500
              ? `Provocarea către ${opp.name} a expirat`
              : `${solo ? opp.name : `Echipa ${opp.name}`} a refuzat provocarea`}
          </h2>
          <p className="text-muted">{solo ? 'Încearcă alt jucător.' : 'Încearcă altă echipă.'}</p>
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
        // la poze, totul mai strâns, ca poza și cele 4 variante să încapă pe un telefon fără scroll
        <section className={`flex flex-col ${game.id === 'face' ? 'gap-3' : 'gap-4'}`}>
          <div className="flex items-center justify-between text-sm text-muted">
            <span>
              {game.id === 'trivia' ? 'Întrebarea' : game.name} · {question.idx + 1} din {battle.total_q}
            </span>
            <span className={`font-semibold tabular-nums ${secondsLeft <= 5 ? 'text-danger' : 'text-fg'}`}>
              {secondsLeft} s<span className="sr-only"> rămase</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200 ease-linear"
              style={{ width: `${(secondsLeft / questionSeconds(battle)) * 100}%` }}
            />
          </div>
          <QuestionText game={game.id} text={question.text} image={question.image} />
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
                  className={`flex items-center gap-3 rounded-2xl px-4 text-left text-lg transition-colors ${game.id === 'face' ? 'min-h-13' : 'min-h-16'} ${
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
              Răspuns trimis. Vezi dacă e corect când răspund toți sau când expiră timpul.
            </p>
          )}
        </section>
      )}

      {phase === 'reveal' && battle.last_reveal && (
        <Reveal
          question={seen[battle.last_reveal.idx]}
          correct={battle.last_reveal.correct}
          picked={choices[battle.last_reveal.idx]}
          game={game.id}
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
    <section aria-label="Scor" className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[22px] bg-surface p-5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {opp.mode === 'solo' ? (
            <Avatar name={me.name} url={me.avatar} size={24} />
          ) : (
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: me.color }} aria-hidden />
          )}
          <span className="truncate text-sm text-muted">{me.name}</span>
        </div>
        <div className="display mt-2 text-5xl font-bold tabular-nums leading-none">{myScore}</div>
      </div>
      <span className="text-xs font-medium uppercase tracking-wider text-muted">vs</span>
      <div className="min-w-0 text-right">
        <div className="flex items-center justify-end gap-2">
          <span className="truncate text-sm text-muted">{opp.name}</span>
          {opp.mode === 'solo' ? (
            <Avatar name={opp.name} url={opp.avatar} size={24} />
          ) : (
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: opp.color }} aria-hidden />
          )}
        </div>
        <div className="display mt-2 text-5xl font-bold tabular-nums leading-none">{oppScore}</div>
      </div>
    </section>
  )
}

function Reveal({
  question,
  correct,
  picked,
  game,
  footer,
}: {
  question?: { text: string; options: string[]; image?: string | null }
  correct: number
  picked?: number
  game: BattleGame
  footer: string
}) {
  const verdict = picked === undefined ? 'N-ai răspuns la timp' : picked === correct ? 'Corect' : 'Greșit'
  return (
    <section className="flex flex-col gap-3" aria-live="polite">
      <h2
        className={`text-center text-3xl font-bold ${picked === correct ? 'text-ok' : picked === undefined ? 'text-muted' : 'text-danger'}`}
      >
        {verdict}
      </h2>
      {question && (
        <>
          {game === 'emoji' ? (
            <p className="text-center text-4xl tracking-widest" aria-label={`Emoji: ${question.text}`}>
              {question.text}
            </p>
          ) : game === 'face' && question.image ? (
            // la reveal se vede și cine era
            <FaceImage key={question.image} src={question.image} small caption={`Era ${question.options[correct]}`} />
          ) : (
            <p className="text-center text-muted">{question.text}</p>
          )}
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
      <span
        className={`grid h-16 w-16 place-items-center rounded-full ${won ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted'}`}
        aria-hidden
      >
        <Icon name={tie ? 'equal' : won ? 'trophy' : 'battle'} className="h-7 w-7" />
      </span>
      {opp.mode === 'solo' ? (
        <>
          <h2 className="page-title">{tie ? 'Egalitate' : won ? 'Ai câștigat' : 'Ai pierdut'}</h2>
          <p className="text-muted">
            {tie ? `Același scor ca ${opp.name}.` : won ? `L-ai învins pe ${opp.name}.` : `${opp.name} a fost mai rapid de data asta.`}
          </p>
        </>
      ) : (
        <>
          <h2 className="page-title">{tie ? 'Egalitate' : won ? 'Ați câștigat' : 'Ați pierdut'}</h2>
          <p className="text-muted">
            {tie ? `Același scor ca echipa ${opp.name}.` : won ? `Ați învins echipa ${opp.name}.` : `Echipa ${opp.name} a fost mai rapidă de data asta.`}
          </p>
          <p className="text-lg">
            <b className="tabular-nums">+{myScore}</b> puncte pentru {me.name}
          </p>
        </>
      )}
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

/**
 * Textul întrebării: la emoji, rândul de emoji mare, centrat, cu întrebarea deasupra; la poze, poza decupată
 * deasupra întrebării.
 */
function QuestionText({ game, text, image }: { game: BattleGame; text: string; image?: string | null }) {
  if (game === 'face') {
    return (
      <>
        {image && <FaceImage key={image} src={image} />}
        <h2 className="text-center text-xl font-semibold leading-snug">{text}</h2>
      </>
    )
  }
  if (game !== 'emoji') return <h2 className="text-2xl font-semibold leading-snug">{text}</h2>
  return (
    <div className="flex flex-col items-center gap-3 rounded-[22px] bg-surface px-4 py-6">
      <h2 className="text-lg font-semibold text-muted">{battleGame(game).prompt}</h2>
      <p className="text-center text-5xl leading-tight tracking-widest" aria-label={`Emoji: ${text}`}>
        {text}
      </p>
    </div>
  )
}

/**
 * Poza decupată la „Ghicește artistul”: pătrată, cu colțuri rotunjite și un schelet cât se încarcă.
 * E un fișier separat, deja decupat (nu poza întreagă cu crop din CSS), numit după id-ul întrebării.
 * `key={src}` la folosire, ca scheletul să apară din nou la poza următoare.
 */
function FaceImage({ src, small = false, caption }: { src: string; small?: boolean; caption?: string }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading')
  const ref = useRef<HTMLImageElement>(null)
  // poza preîncărcată (useBattle) poate fi deja gata înainte de onLoad
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setState('loaded')
  }, [])
  return (
    <figure className={`mx-auto flex w-full flex-col items-center gap-2 ${small ? 'max-w-[min(8rem,16vh)]' : 'max-w-[min(16rem,20vh)]'}`}>
      <div className="relative aspect-square w-full overflow-hidden rounded-[22px] bg-surface">
        {state === 'loading' && <Skeleton className="absolute inset-0 h-full w-full rounded-[22px]" />}
        {state === 'error' ? (
          <div className="grid h-full place-items-center p-3 text-center text-sm text-muted">Poza nu s-a încărcat</div>
        ) : (
          <img
            ref={ref}
            src={src}
            alt={caption ?? 'O porțiune din fața unui artist din line-up'}
            width={400}
            height={400}
            decoding="async"
            draggable={false}
            onLoad={() => setState('loaded')}
            onError={() => setState('error')}
            className={`h-full w-full select-none object-cover transition-opacity duration-200 ${state === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
          />
        )}
      </div>
      {state === 'loading' && <span className="sr-only">Se încarcă poza</span>}
      {caption && <figcaption className="text-center font-semibold">{caption}</figcaption>}
    </figure>
  )
}
