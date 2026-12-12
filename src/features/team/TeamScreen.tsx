// Ecranul „Echipa mea” (FE-07): membri, artiști comuni, icebreaker, ghost mode, ieșire, raportare.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorText, Toggle } from '../../components/ui'
import { api } from '../../services/api'
import { load, save } from '../../services/mock-utils'
import {
  ApiError,
  TEAM_MAX,
  TEAM_NAME_MAX,
  TEAM_NAME_MIN,
  type Profile,
  type Team,
  type TeamInvite,
  type TeamMember,
} from '../../types'
import { useSession } from '../user/session'
import { AGE_GROUP_LABEL } from '../user/ticket'
import { FriendsPanel } from './FriendsPanel'
import { useTeam } from './useTeam'

const HIDDEN_KEY = 'qu.hidden' // utilizatorii raportați: ascunși doar în interfață (regulă soft)

const REPORT_REASONS = ['Comportament nepotrivit', 'Limbaj jignitor', 'Spam sau reclame', 'Pare să nu aibă vârsta potrivită']

/** „poarta-2” → „Poarta 2”, până primim numele cozilor din queues.json (PA-01). */
function queueLabel(id: string) {
  const s = id.replace(/-/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function errorMessage(e: unknown) {
  return e instanceof ApiError || e instanceof Error ? e.message : 'Ceva n-a mers. Încearcă din nou.'
}

export function TeamScreen() {
  const { profile, setProfile } = useSession()
  const { team, setTeam, loading } = useTeam()

  if (!profile) return null
  if (loading) return <p className="pt-10 text-center text-muted">Se încarcă echipa…</p>

  return team ? (
    <TeamView team={team} me={profile} onLeft={() => setTeam(null)} onProfile={setProfile} />
  ) : (
    <NoTeam me={profile} onFound={setTeam} />
  )
}

// ── fără echipă ──────────────────────────────────────────────────────────

function NoTeam({ me, onFound }: { me: Profile; onFound: (t: Team) => void }) {
  const [searching, setSearching] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [invites, setInvites] = useState<TeamInvite[]>([])
  const [answering, setAnswering] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [teamName, setTeamName] = useState('')
  const [saving, setSaving] = useState(false)
  const [needsQueue, setNeedsQueue] = useState(false)

  // invitațiile primite: polling până există un abonament Realtime pentru ele
  useEffect(() => {
    let alive = true
    const load = () => api.getInvites().then((list) => alive && setInvites(list)).catch(() => {})
    load()
    const t = setInterval(load, 2000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

  async function find() {
    setSearching(true)
    setMessage(null)
    setError(null)
    setNeedsQueue(false)
    try {
      const team = await api.findTeam()
      if (team) onFound(team)
      else setMessage('Nu e nimeni compatibil în coadă acum. Încearcă din nou peste un minut.')
    } catch (e) {
      // matching-ul caută oameni din coada ta, deci întâi alegi o coadă pe hartă
      if (e instanceof ApiError && e.code === 'NOT_IN_QUEUE') setNeedsQueue(true)
      else setError(errorMessage(e))
    } finally {
      setSearching(false)
    }
  }

  async function create() {
    setSaving(true)
    setError(null)
    try {
      onFound(await api.createTeam(teamName))
    } catch (e) {
      setError(errorMessage(e))
      setSaving(false)
    }
  }

  async function respond(invite: TeamInvite, accept: boolean) {
    setAnswering(invite.team_id)
    setError(null)
    try {
      const team = await api.respondInvite(invite.team_id, accept)
      setInvites((list) => list.filter((i) => i.team_id !== invite.team_id))
      if (team) onFound(team)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setAnswering(null)
    }
  }

  return (
    <div className="flex flex-col gap-6 pt-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="grid h-20 w-20 place-items-center rounded-full bg-surface-2 text-4xl" aria-hidden>
          👥
        </div>
        <h1 className="text-2xl font-bold">Nu ești încă într-o echipă</h1>
        <p className="text-muted">Fă echipă cu prietenii tăi sau lasă-ne să te punem cu oameni din coadă.</p>
      </div>

      {invites.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Invitații</h2>
          {invites.map((i) => (
            <div key={i.team_id} className="flex flex-col gap-3 rounded-3xl border border-accent/40 bg-accent/10 p-4">
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 shrink-0 rounded-2xl" style={{ background: i.color }} aria-hidden />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{i.team_name}</div>
                  <div className="text-sm text-muted">
                    {i.from_name} te invită · {i.members_count} {i.members_count === 1 ? 'membru' : 'membri'}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" disabled={!!answering} onClick={() => respond(i, false)}>
                  Refuz
                </Button>
                <Button className="flex-1" loading={answering === i.team_id} disabled={!!answering} onClick={() => respond(i, true)}>
                  Intru
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      <ErrorText>{error}</ErrorText>

      <section className="flex flex-col gap-3 rounded-3xl bg-surface p-4">
        <div>
          <h2 className="font-semibold">Cu prietenii</h2>
          <p className="text-sm text-muted">
            Creezi echipa, apoi îți inviți prietenii din listă. Maximum {TEAM_MAX} oameni, ca battle-urile să fie echilibrate.
          </p>
        </div>
        {creating ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              create()
            }}
          >
            <input
              autoFocus
              value={teamName}
              maxLength={TEAM_NAME_MAX}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Numele echipei"
              className="min-h-11 w-full rounded-2xl border border-line bg-bg px-4 py-3 text-white focus:border-accent focus:outline-none"
            />
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setCreating(false)}>
                Anulează
              </Button>
              <Button type="submit" className="flex-1" loading={saving} disabled={teamName.trim().length < TEAM_NAME_MIN}>
                Creează
              </Button>
            </div>
          </form>
        ) : (
          <Button variant="secondary" onClick={() => setCreating(true)}>
            Creează echipă cu prietenii
          </Button>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-3xl bg-surface p-4">
        <div>
          <h2 className="font-semibold">Cu oameni din coadă</h2>
          <p className="text-sm text-muted">
            Te punem cu 2–5 oameni din aceeași coadă, din grupa ta de vârstă, care ascultă aceeași muzică ca tine.
          </p>
        </div>
        {me.is_ghost && (
          <p className="text-sm text-muted">
            Ești în <b className="text-white">ghost mode</b>, deci nu poți fi pus cu străini.{' '}
            <Link to="/me" className="text-accent">
              Dezactivează-l din „Eu”
            </Link>
            .
          </p>
        )}
        {message && <p className="text-center text-sm text-muted">{message}</p>}
        {needsQueue && (
          <p className="rounded-2xl bg-bg p-3 text-center text-sm">
            Întâi intră într-o coadă pe hartă, apoi te punem cu oamenii de acolo.{' '}
            <Link to="/map" className="font-semibold text-accent">
              Deschide harta
            </Link>
          </p>
        )}
        <Button onClick={find} loading={searching} disabled={me.is_ghost}>
          {searching ? 'Caut oameni compatibili…' : 'Găsește echipă'}
        </Button>
      </section>

      <FriendsPanel me={me} team={null} />
    </div>
  )
}

// ── echipa mea ───────────────────────────────────────────────────────────

function TeamView({
  team,
  me,
  onLeft,
  onProfile,
}: {
  team: Team
  me: Profile
  onLeft: () => void
  onProfile: (p: Profile) => void
}) {
  const [hidden, setHidden] = useState<string[]>(() => load<string[]>(HIDDEN_KEY, []))
  const [reporting, setReporting] = useState<TeamMember | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const members = team.members.filter((m) => !hidden.includes(m.user_id))
  const mine = new Set(me.artists)

  async function leave() {
    setBusy(true)
    setError(null)
    try {
      await api.leaveTeam()
      onLeft()
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  async function setGhost(value: boolean) {
    setError(null)
    try {
      onProfile(await api.updateProfile({ is_ghost: value }))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function report(member: TeamMember, reason: string) {
    await api.reportUser(member.user_id, reason)
    const next = [...new Set([...hidden, member.user_id])]
    save(HIDDEN_KEY, next)
    setHidden(next)
    setReporting(null)
    setNotice(`Mulțumim. L-am raportat pe ${member.display_name} și nu-l mai vezi în echipă.`)
  }

  return (
    <div className="flex flex-col gap-5">
      {/* antet: numele și culoarea echipei (aceeași culoare ca markerul de pe hartă) */}
      <section className="overflow-hidden rounded-3xl bg-surface">
        <div className="h-2" style={{ background: team.color }} />
        <div className="flex items-center gap-4 p-4">
          <div
            className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-2xl font-black text-white"
            style={{ background: team.color }}
            aria-hidden
          >
            {team.name.slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-bold">{team.name}</h1>
            <p className="text-sm text-muted">
              {team.origin === 'friends' ? 'Echipă de prieteni' : queueLabel(team.queue_id)} · {AGE_GROUP_LABEL[team.age_group]}
            </p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-black">{team.score}</div>
            <div className="text-xs text-muted">puncte</div>
          </div>
        </div>
      </section>

      {/* icebreaker: vine de la server (LLM sau template), poate întârzia câteva secunde */}
      <section className="rounded-3xl border border-accent/30 bg-accent/10 p-4">
        <h2 className="text-sm font-semibold text-accent">Spargeți gheața</h2>
        {team.icebreaker ? (
          <p className="mt-1 text-lg leading-snug">{team.icebreaker}</p>
        ) : (
          <p className="mt-1 animate-pulse text-muted">Pregătim o întrebare pentru echipa voastră…</p>
        )}
      </section>

      <section className="rounded-3xl bg-surface p-4">
        <h2 className="font-semibold">Artiști comuni</h2>
        <p className="text-xs text-muted">Pe care îi ascultă cel puțin doi membri.</p>
        {team.common_artists.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {team.common_artists.map((a) => (
              <span
                key={a}
                className={`rounded-full px-3 py-1.5 text-sm ${mine.has(a) ? 'bg-accent/20 text-white' : 'bg-surface-2 text-muted'}`}
              >
                {a}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-sm text-muted">Încă niciun artist comun. Aveți ce descoperi unii de la alții!</p>
        )}
        {team.common_artists.some((a) => mine.has(a)) && (
          <p className="mt-3 text-xs text-muted">Cei evidențiați sunt și în lista ta.</p>
        )}
      </section>

      <section className="rounded-3xl bg-surface p-4">
        <h2 className="font-semibold">
          Membri{' '}
          <span className="text-muted">
            ({team.members.length + team.pending_invites.length}/{TEAM_MAX})
          </span>
        </h2>
        <ul className="mt-2 flex flex-col">
          {members.map((m) => {
            const isMe = m.user_id === me.id
            return (
              <li key={m.user_id} className="flex min-h-14 items-center gap-3 border-b border-line/60 last:border-0">
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 font-bold"
                  style={isMe ? { background: team.color } : undefined}
                  aria-hidden
                >
                  {m.display_name.slice(0, 1).toUpperCase()}
                </span>
                <span className="flex-1 truncate">
                  {m.display_name}
                  {isMe && <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">tu</span>}
                </span>
                {!isMe && (
                  <button
                    type="button"
                    className="min-h-11 px-2 text-sm text-muted active:text-white"
                    onClick={() => setReporting(m)}
                  >
                    Raportează
                  </button>
                )}
              </li>
            )
          })}
          {team.pending_invites.map((p) => (
            <li key={p.user_id} className="flex min-h-14 items-center gap-3 border-b border-line/60 opacity-60 last:border-0">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-dashed border-line font-bold" aria-hidden>
                {p.display_name.slice(0, 1).toUpperCase()}
              </span>
              <span className="flex-1 truncate">{p.display_name}</span>
              <span className="text-xs text-muted">invitat · așteaptă</span>
            </li>
          ))}
        </ul>
      </section>

      <FriendsPanel me={me} team={team} />

      {notice && <p className="rounded-2xl bg-ok/10 px-4 py-3 text-sm text-ok">{notice}</p>}
      <ErrorText>{error}</ErrorText>

      <section className="flex items-center gap-4 rounded-3xl bg-surface p-4">
        <div className="flex-1">
          <h2 className="font-semibold">Ghost mode</h2>
          <p className="text-sm text-muted">Rămâi în echipă, dar nu apari pe hartă și nu ești pus în echipe noi.</p>
        </div>
        <Toggle label="Ghost mode" checked={me.is_ghost} onChange={setGhost} />
      </section>

      {confirmLeave ? (
        <div className="flex flex-col gap-3 rounded-3xl bg-surface p-4">
          <p className="text-center">Sigur vrei să ieși din {team.name}?</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setConfirmLeave(false)}>
              Rămân
            </Button>
            <Button variant="danger" className="flex-1" loading={busy} onClick={leave}>
              Ies
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="danger" onClick={() => setConfirmLeave(true)}>
          Ieși din echipă
        </Button>
      )}

      {reporting && <ReportSheet member={reporting} onClose={() => setReporting(null)} onSubmit={report} />}
    </div>
  )
}

// ── raportare ────────────────────────────────────────────────────────────

function ReportSheet({
  member,
  onClose,
  onSubmit,
}: {
  member: TeamMember
  onClose: () => void
  onSubmit: (m: TeamMember, reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    if (!reason) return
    setSending(true)
    setError(null)
    try {
      await onSubmit(member, reason)
    } catch (e) {
      setError(errorMessage(e))
      setSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-end bg-black/60" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Raportează pe ${member.display_name}`}
        className="safe-bottom mx-auto w-full max-w-md rounded-t-3xl bg-surface px-5 pt-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-xl font-bold">Raportează pe {member.display_name}</h2>
        <p className="mt-1 text-sm text-muted">
          Raportul ajunge la organizatori. {member.display_name} nu află cine l-a raportat.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          {REPORT_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reason === r}
              onClick={() => setReason(r)}
              className={`min-h-12 rounded-2xl border px-4 text-left ${
                reason === r ? 'border-accent bg-accent/15' : 'border-line bg-bg'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
        <div className="mt-4 flex gap-2 pb-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Anulează
          </Button>
          <Button className="flex-1" disabled={!reason} loading={sending} onClick={send}>
            Trimite
          </Button>
        </div>
      </div>
    </div>
  )
}
