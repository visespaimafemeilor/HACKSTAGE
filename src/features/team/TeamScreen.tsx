// Ecranul „Echipa mea” (FE-07): membri, artiști comuni, icebreaker, ghost mode, ieșire, raportare.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, ErrorText, inputClass, LoadingBlock, Section, Toggle } from '../../components/ui'
import { Icon } from '../../components/icons'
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
  type NearbyTeam,
  type TeamMatchProposal,
  type TeamMember,
} from '../../types'
import { useSession } from '../user/session'
import { AGE_GROUP_LABEL } from '../user/ticket'
import { FriendsPanel } from './FriendsPanel'
import { TeamChat } from './TeamChat'
import { TeammateSheet } from './TeammateSheet'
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
  if (loading) return <LoadingBlock label="Se încarcă echipa" lines={4} />

  return team ? (
    <TeamView team={team} me={profile} onLeft={() => setTeam(null)} onRenamed={setTeam} onProfile={setProfile} />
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
  const [proposals, setProposals] = useState<TeamMatchProposal[]>([])
  const [answering, setAnswering] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [teamName, setTeamName] = useState('')
  const [matchTeamName, setMatchTeamName] = useState('')
  const [saving, setSaving] = useState(false)
  const [needsQueue, setNeedsQueue] = useState(false)
  const [nearby, setNearby] = useState<NearbyTeam[] | null>(null)
  const [loadingNearby, setLoadingNearby] = useState(false)
  const [joining, setJoining] = useState<string | null>(null)
  const proposalIdRef = useRef<string | null>(null)

  const proposal = proposals[0] ?? null
  const myProposalMember = proposal?.members.find((member) => member.user_id === me.id)

  // Invitațiile și propunerile de match sunt reîmprospătate până există abonament Realtime.
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const [inviteList, matchProposals] = await Promise.all([api.getInvites(), api.getMatchProposals()])
        if (alive) {
          const nextProposalId = matchProposals[0]?.id ?? null
          if (proposalIdRef.current && !nextProposalId) {
            setMessage('Propunerea nu mai este disponibilă. Poți căuta din nou.')
          }
          proposalIdRef.current = nextProposalId
          setInvites(inviteList)
          setProposals(matchProposals)
        }
      } catch (e) {
        if (alive) setError(errorMessage(e))
      }
    }
    load()
    const t = setInterval(load, 2000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

  function failed(e: unknown) {
    // propunerile pornesc de la coada ta, deci întâi alegi o coadă pe hartă
    if (e instanceof ApiError && e.code === 'NOT_IN_QUEUE') setNeedsQueue(true)
    else setError(errorMessage(e))
  }

  /** „Găsește echipă”: echipele din jur, ca să alegi tu în care ceri să intri. */
  async function loadNearby() {
    setLoadingNearby(true)
    setMessage(null)
    setError(null)
    setNeedsQueue(false)
    try {
      setNearby(await api.nearbyTeams())
    } catch (e) {
      failed(e)
    } finally {
      setLoadingNearby(false)
    }
  }

  async function askToJoin(team: NearbyTeam) {
    setJoining(team.team_id)
    setMessage(null)
    setError(null)
    setNeedsQueue(false)
    try {
      setProposals([await api.requestJoinTeam(team.team_id)])
    } catch (e) {
      failed(e)
      if (e instanceof ApiError && (e.code === 'TEAM_FULL' || e.code === 'FORBIDDEN')) loadNearby()
    } finally {
      setJoining(null)
    }
  }

  /** Echipă nouă, cu numele ales de tine, cu oameni liberi din coada ta. */
  async function find() {
    setSearching(true)
    setMessage(null)
    setError(null)
    setNeedsQueue(false)
    try {
      const match = await api.findTeam(matchTeamName)
      if (match) setProposals([match])
      else setMessage('Nu e nimeni liber în coada ta acum. Alege o echipă din jur sau încearcă din nou peste un minut.')
    } catch (e) {
      failed(e)
    } finally {
      setSearching(false)
    }
  }

  async function respondToMatch(accept: boolean) {
    if (!proposal) return
    setAnswering(proposal.id)
    setError(null)
    try {
      const team = await api.respondMatchProposal(proposal.id, accept)
      if (team) onFound(team)
      else if (accept) setMessage('Ai acceptat. Așteptăm răspunsul tuturor înainte să intri în echipă.')
      else {
        proposalIdRef.current = null
        setProposals((list) => list.filter((item) => item.id !== proposal.id))
        setMessage('Ai refuzat propunerea. Poți căuta din nou când vrei.')
      }
      if (accept && !team) setProposals(await api.getMatchProposals())
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setAnswering(null)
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
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="page-title">Nu ești în nicio echipă</h1>
        <p className="mt-2 text-muted">
          O echipă are între 2 și {TEAM_MAX} oameni. O poți face cu prietenii sau poți accepta o propunere de la oameni din coada ta.
        </p>
      </header>

      {invites.length > 0 && (
        <section aria-labelledby="invites-title" className="flex flex-col gap-3">
          <h2 id="invites-title" className="eyebrow">
            {invites.length === 1 ? 'O invitație' : `${invites.length} invitații`}
          </h2>
          {invites.map((i) => (
            <div key={i.team_id} className="flex flex-col gap-4 rounded-[22px] bg-surface p-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="h-9 w-9 shrink-0 rounded-full" style={{ background: i.color }} aria-hidden />
                <div className="min-w-0">
                <div className="display truncate text-lg font-semibold">{i.team_name}</div>
                <div className="text-sm text-muted">
                  De la {i.from_name} · {i.members_count} {i.members_count === 1 ? 'membru' : 'membri'} acum
                </div>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" disabled={!!answering} onClick={() => respond(i, false)}>
                  Refuz
                </Button>
                <Button className="flex-1" loading={answering === i.team_id} disabled={!!answering} onClick={() => respond(i, true)}>
                  Intru în echipă
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      <ErrorText>{error}</ErrorText>

      <Section
        title="Cu oameni din jur"
        description="Alegi o echipă din jur în care să intri sau propui una nouă cu oameni din coada ta. Nimeni nu intră fără să accepte."
      >
        <div className="flex flex-col gap-3">
          {me.is_ghost && (
            <p className="flex gap-2 text-sm text-muted">
              <Icon name="eye-off" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Ai ghost mode pornit, așa că nu te putem pune cu necunoscuți.{' '}
                <Link to="/me" className="font-medium text-accent-ink underline underline-offset-2 hover:underline">
                  Oprește-l din Profil
                </Link>
              </span>
            </p>
          )}
          {message && (
            <p role="status" className="text-sm text-muted">
              {message}
            </p>
          )}
          {needsQueue && (
            <p role="status" className="text-sm">
              Întâi marchează pe hartă coada la care stai.{' '}
              <Link to="/map" className="font-medium text-accent-ink underline underline-offset-2 hover:underline">
                Deschide harta
              </Link>
            </p>
          )}
          {proposal ? (
            <div className="rounded-2xl bg-surface-2 p-4">
              <div className="flex items-center gap-3">
                <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: proposal.color }} aria-hidden />
                <div>
                  <h3 className="font-semibold">{proposal.team_name}</h3>
                  <p className="text-sm text-muted">Propusă de {proposal.created_by_name}</p>
                </div>
              </div>
              <ul className="mt-3 flex flex-col gap-2">
                {proposal.members.map((member) => (
                  <li key={member.user_id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate">{member.display_name}{member.user_id === me.id ? ' (tu)' : ''}</span>
                    <span className={member.status === 'accepted' ? 'text-ok' : 'text-muted'}>
                      {member.status === 'accepted' ? 'A acceptat' : member.user_id === me.id ? 'Răspunde tu' : 'În așteptare'}
                    </span>
                  </li>
                ))}
              </ul>
              {myProposalMember?.status === 'pending' ? (
                <div className="mt-4 flex gap-2">
                  <Button variant="secondary" className="flex-1" disabled={!!answering} onClick={() => respondToMatch(false)}>
                    Refuz
                  </Button>
                  <Button className="flex-1" loading={answering === proposal.id} disabled={!!answering} onClick={() => respondToMatch(true)}>
                    Accept și intru
                  </Button>
                </div>
              ) : (
                <p role="status" className="mt-4 text-sm text-muted">Ai acceptat. Vei intra când toți ceilalți acceptă.</p>
              )}
            </div>
          ) : (
            <>
              <Button onClick={loadNearby} loading={loadingNearby} disabled={me.is_ghost}>
                {nearby ? 'Reîncarcă echipele din jur' : 'Găsește echipă'}
              </Button>
              {nearby && (
                nearby.length === 0 ? (
                  <p role="status" className="text-sm text-muted">
                    Nu e nicio echipă cu loc liber în jur. Fă una nouă mai jos.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2" aria-label="Echipele din jur">
                    {nearby.map((t) => (
                      <li key={t.team_id} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-4">
                        <span className="h-9 w-9 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold">{t.name}</div>
                          <div className="text-sm text-muted">
                            {t.size} din {TEAM_MAX} ·{' '}
                            {t.same_queue ? 'la coada ta' : t.queue_name ?? (t.queue_id ? queueLabel(t.queue_id) : 'în festival')}
                          </div>
                          {t.common_artists.length > 0 && (
                            <div className="truncate text-xs text-muted">Ascultați: {t.common_artists.slice(0, 3).join(', ')}</div>
                          )}
                        </div>
                        <Button
                          variant="secondary"
                          className="shrink-0"
                          loading={joining === t.team_id}
                          disabled={!!joining}
                          onClick={() => askToJoin(t)}
                        >
                          Cer să intru
                        </Button>
                      </li>
                    ))}
                  </ul>
                )
              )}

              <form
                className="mt-2 flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  find()
                }}
              >
                <label htmlFor="match-team-name" className="text-sm font-medium">Sau fă o echipă nouă cu oameni din coada ta</label>
                <input
                  id="match-team-name"
                  value={matchTeamName}
                  maxLength={TEAM_NAME_MAX}
                  onChange={(e) => setMatchTeamName(e.target.value)}
                  placeholder={`Numele echipei (${TEAM_NAME_MIN}–${TEAM_NAME_MAX} caractere)`}
                  className={inputClass}
                />
                <Button type="submit" variant="secondary" loading={searching} disabled={me.is_ghost || matchTeamName.trim().length < TEAM_NAME_MIN}>
                  {searching ? 'Caut în coada ta…' : 'Propune echipă nouă'}
                </Button>
              </form>
            </>
          )}
        </div>
      </Section>

      <Section
        title="Cu prietenii"
        description="Creezi echipa, apoi îți inviți prietenii din lista de mai jos."
      >
        {creating ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              create()
            }}
          >
            <label htmlFor="team-name" className="text-sm font-medium">
              Numele echipei
            </label>
            <input
              id="team-name"
              autoFocus
              value={teamName}
              maxLength={TEAM_NAME_MAX}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder={`${TEAM_NAME_MIN}–${TEAM_NAME_MAX} caractere`}
              className={inputClass}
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
          <Button variant="secondary" className="w-full" disabled={!!proposal} onClick={() => setCreating(true)}>
            Creează o echipă
          </Button>
        )}
      </Section>

      <FriendsPanel me={me} team={null} />
    </div>
  )
}

// ── echipa mea ───────────────────────────────────────────────────────────

function TeamView({
  team,
  me,
  onLeft,
  onRenamed,
  onProfile,
}: {
  team: Team
  me: Profile
  onLeft: () => void
  onRenamed: (team: Team) => void
  onProfile: (p: Profile) => void
}) {
  // lista e a celui care raportează (pe același telefon pot intra mai mulți, cu bilete diferite)
  const hiddenKey = `${HIDDEN_KEY}:${me.id}`
  const [hidden, setHidden] = useState<string[]>(() => load<string[]>(hiddenKey, []))
  const [reporting, setReporting] = useState<TeamMember | null>(null)
  const [viewing, setViewing] = useState<TeamMember | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [teamName, setTeamName] = useState(team.name)
  const [savingName, setSavingName] = useState(false)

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

  async function rename() {
    setSavingName(true)
    setError(null)
    try {
      onRenamed(await api.renameTeam(teamName))
      setEditingName(false)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSavingName(false)
    }
  }

  async function report(member: TeamMember, reason: string) {
    await api.reportUser(member.user_id, reason)
    const next = [...new Set([...hidden, member.user_id])]
    save(hiddenKey, next)
    setHidden(next)
    setReporting(null)
    setNotice(`Mulțumim. L-am raportat pe ${member.display_name} și nu-l mai vezi în echipă.`)
  }

  return (
    <div className="flex flex-col gap-8">
      {/* antet: numele și culoarea echipei (aceeași culoare ca markerul de pe hartă) */}
      <header className="rounded-[22px] bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="eyebrow truncate">
            {team.origin === 'friends' ? 'Echipă de prieteni' : queueLabel(team.queue_id)} · {AGE_GROUP_LABEL[team.age_group]}
          </p>
          <p className="shrink-0 rounded-full bg-surface-2 px-3 py-1 text-sm">
            <span className="font-semibold tabular-nums">{team.score}</span> <span className="text-muted">puncte</span>
          </p>
        </div>
        <h1 className="page-title mt-5 break-words">{team.name}</h1>
        {editingName ? (
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              rename()
            }}
          >
            <label htmlFor="rename-team" className="text-sm font-medium">Numele echipei</label>
            <input id="rename-team" value={teamName} maxLength={TEAM_NAME_MAX} onChange={(e) => setTeamName(e.target.value)} className={inputClass} />
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditingName(false)}>Anulează</Button>
              <Button type="submit" className="flex-1" loading={savingName} disabled={teamName.trim().length < TEAM_NAME_MIN}>Salvează</Button>
            </div>
          </form>
        ) : (
          <button type="button" className="mt-2 text-sm font-medium text-accent-ink underline underline-offset-2" onClick={() => { setTeamName(team.name); setEditingName(true) }}>
            Schimbă numele echipei
          </button>
        )}
        <div className="mt-5 flex items-center gap-3">
          <div className="flex -space-x-2" aria-hidden>
            {members.slice(0, 6).map((m) => (
              <span
                key={m.user_id}
                className="grid h-9 w-9 place-items-center rounded-full border-2 border-surface text-sm font-semibold text-white"
                style={{ background: m.user_id === me.id ? team.color : '#5a554d' }}
              >
                {m.display_name.slice(0, 1).toUpperCase()}
              </span>
            ))}
          </div>
          <p className="text-sm text-muted">
            {team.members.length} din {TEAM_MAX} locuri
          </p>
          <span className="ml-auto h-3 w-3 rounded-full" style={{ background: team.color }} aria-hidden title="Culoarea echipei pe hartă" />
        </div>
      </header>

      {/* icebreaker: vine de la server (LLM sau template), poate întârzia câteva secunde */}
      <section aria-labelledby="icebreaker-title" className="-mt-4 rounded-[22px] bg-accent p-5 text-on-accent">
        <h2 id="icebreaker-title" className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-on-accent/65">
          Întrebare de început
        </h2>
        {team.icebreaker ? (
          <p className="display mt-3 text-[22px] font-semibold leading-snug">{team.icebreaker}</p>
        ) : team.members.length < 2 ? (
          <p className="display mt-3 text-lg font-medium leading-snug">Primiți o întrebare de pornire când mai intră cineva în echipă.</p>
        ) : (
          <div role="status" className="mt-3 flex flex-col gap-2">
            <span className="sr-only">Pregătim o întrebare pentru echipa voastră</span>
            <span className="block h-5 w-full animate-pulse rounded bg-on-accent/15" />
            <span className="block h-5 w-3/5 animate-pulse rounded bg-on-accent/15" />
          </div>
        )}
      </section>

      <TeamChat team={team} me={me} hidden={hidden} onReport={setReporting} onOpenProfile={setViewing} />

      <Section title="Artiști comuni" description="Ascultați de cel puțin doi membri din echipă.">
        {team.common_artists.length ? (
          <>
            <ul className="flex flex-wrap gap-2">
              {team.common_artists.map((a) => (
                <li
                  key={a}
                  className={`rounded-full px-3.5 py-1.5 text-sm ${mine.has(a) ? 'bg-accent font-medium text-on-accent' : 'bg-surface-2'}`}
                >
                  {a}
                </li>
              ))}
            </ul>
            {team.common_artists.some((a) => mine.has(a)) && (
              <p className="mt-3 text-xs text-muted">Cei evidențiați sunt și în lista ta.</p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted">
            Niciun artist comun încă. Întrebați-vă ce ascultați, de aici pornesc cele mai bune discuții la coadă.
          </p>
        )}
      </Section>

      <Section
        title="Membri"
        aside={
          <span className="text-sm tabular-nums text-muted">
            {team.members.length + team.pending_invites.length} din {TEAM_MAX}
          </span>
        }
      >
        <ul className="flex flex-col divide-y divide-line">
          {members.map((m) => {
            const isMe = m.user_id === me.id
            return (
              <li key={m.user_id} className="flex min-h-14 items-center gap-3">
                {isMe ? (
                  <>
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-semibold"
                      style={{ background: team.color, color: '#fff' }}
                      aria-hidden
                    >
                      {m.display_name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="flex-1 truncate">
                      {m.display_name}
                      <span className="ml-2 text-sm text-muted">(tu)</span>
                    </span>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setViewing(m)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left hover:text-accent-ink"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold" aria-hidden>
                      {m.display_name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{m.display_name}</span>
                      <span className="block text-xs text-muted">Vezi profilul</span>
                    </span>
                  </button>
                )}
                {!isMe && (
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center gap-1.5 px-2 text-sm text-muted hover:text-fg"
                    onClick={() => setReporting(m)}
                    aria-label={`Raportează pe ${m.display_name}`}
                  >
                    <Icon name="flag" className="h-4 w-4" />
                    Raportează
                  </button>
                )}
              </li>
            )
          })}
          {team.pending_invites.map((p) => (
            <li key={p.user_id} className="flex min-h-14 items-center gap-3 text-muted">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-dashed border-line text-sm font-semibold" aria-hidden>
                {p.display_name.slice(0, 1).toUpperCase()}
              </span>
              <span className="flex-1 truncate">{p.display_name}</span>
              <span className="text-xs">invitat, încă n-a răspuns</span>
            </li>
          ))}
        </ul>
      </Section>

      <FriendsPanel me={me} team={team} />

      {notice && (
        <p role="status" className="border-l-2 border-ok py-1 pl-3 text-sm text-ok">
          {notice}
        </p>
      )}
      <ErrorText>{error}</ErrorText>

      <Section
        title="Ghost mode"
        description="Rămâi în echipă, dar nu apari pe hartă și nu ești pus în echipe noi."
        aside={<Toggle label="Ghost mode" checked={me.is_ghost} onChange={setGhost} />}
      />

      <Section title="Ieși din echipă" description={confirmLeave ? `Sigur ieși din ${team.name}? Punctele rămân la echipă.` : undefined}>
        {confirmLeave ? (
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setConfirmLeave(false)} autoFocus>
              Rămân
            </Button>
            <Button variant="danger" className="flex-1" loading={busy} onClick={leave}>
              Da, ies
            </Button>
          </div>
        ) : (
          <Button variant="danger" className="w-full" onClick={() => setConfirmLeave(true)}>
            Ieși din echipă
          </Button>
        )}
      </Section>

      {viewing && (
        <TeammateSheet
          member={viewing}
          onClose={() => setViewing(null)}
          onReport={(m) => {
            setViewing(null)
            setReporting(m)
          }}
        />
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
  const dialogRef = useRef<HTMLDivElement>(null)

  // Escape închide; focusul intră în dialog și se întoarce unde era la închidere
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])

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
    <div className="fixed inset-0 z-[1400] flex items-end bg-black/50" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        className="safe-bottom mx-auto w-full max-w-md rounded-t-[26px] bg-surface px-5 pt-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="report-title" className="text-xl font-semibold tracking-tight">
          Raportează pe {member.display_name}
        </h2>
        <p className="mt-1 text-sm text-muted">
          Raportul ajunge la organizatori. {member.display_name} nu află cine l-a raportat.
        </p>
        <fieldset className="mt-4">
          <legend className="sr-only">Motivul raportării</legend>
          <div className="flex flex-col divide-y divide-line border-y border-line">
            {REPORT_REASONS.map((r) => (
              <label key={r} className="flex min-h-12 cursor-pointer items-center gap-3">
                <input
                  type="radio"
                  name="report-reason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                {r}
              </label>
            ))}
          </div>
        </fieldset>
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
