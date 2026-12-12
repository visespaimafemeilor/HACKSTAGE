// Mock pentru hartă (FE-05/06). Joacă rolul SERVERULUI: aceleași reguli ca join-queue + RPC-urile de hartă din plan
// (point-in-polygon, filtre de vârstă, ghost). Boții și densitatea sunt deterministe (mock/world.ts, seed 42).
// Profilul curent vine din currentProfile() (features/user). Latență simulată 150–400 ms.

import { festival, queues } from '../../data/festivals/nibiru'
import { pointInPolygon } from '../../lib/geo'
import type { PixelTuple } from '../../lib/mapCoords'
import { hashString } from '../../lib/rng'
import { uuid } from '../../lib/uuid'
import type { Api } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import {
  ApiError,
  type MemberPosition,
  type PlayerMarker,
  type Profile,
  type Team,
  type TeamMatchProposal,
  type NearbyTeam,
  type TeamMarker,
} from '../../types'
import userArtists from '../user/data/artists.json'
import { currentProfile } from '../user/api.mock.user'
import {
  DENSITY_TICK_MS, TEAM_COLORS, centerOf, commonArtists, densityFor, generateWorld,
  type MockTeam,
} from './mock/world'
import { matchScore } from '../user/aboutMe'

export type MapApi = Pick<Api, 'joinQueue' | 'getQueueDensity' | 'getTeamMarkers' | 'getPlayerMarkers' | 'getTeammatePositions'>

const MAX_TEAM = 6
const STATE_KEY = 'qu.map.mock'

// Boții aleg din aceeași listă de artiști ca utilizatorii la onboarding, ca Jaccard-ul să aibă sens.
const world = generateWorld(queues, userArtists as string[])
const botById = new Map(world.bots.map((b) => [b.id, b]))

/** Starea utilizatorilor reali din mock (poziție + echipă), persistată în localStorage, pe profil. */
interface Stored {
  positions: Record<string, { queue_id: string; x: number; y: number }>
  teamOf: Record<string, string>
  created: MockTeam[]
  proposals: Record<string, StoredMatchProposal>
  renamed: Record<string, string>
}
interface StoredMatchProposal {
  id: string
  team_name: string
  color: string
  queue_id: string
  age_group: Profile['age_group']
  created_by: string
  created_by_name: string
  member_ids: string[]
  participant_ids: string[]
  accepted_ids: string[]
  target_team_id: string | null
  expires_at: number
  active: boolean
  /** cine a refuzat și când; refuzul e ținut minte 30 de minute (ca pe server) */
  declined_by?: string
  declined_at?: number
}

const DECLINE_MEMORY_MS = 30 * 60 * 1000
/** Propunerile refuzate recent în care era și `userId`. */
function recentDeclines(userId: string): StoredMatchProposal[] {
  const since = Date.now() - DECLINE_MEMORY_MS
  return Object.values(stored.proposals).filter(
    (proposal) => proposal.declined_at && proposal.declined_at > since && proposal.member_ids.includes(userId),
  )
}
const stored = load<Stored>(STATE_KEY, { positions: {}, teamOf: {}, created: [], proposals: {}, renamed: {} })
stored.proposals ??= {}
stored.renamed ??= {}
for (const proposal of Object.values(stored.proposals)) {
  proposal.expires_at ??= Date.now() + 10 * 60 * 1000
}
// Reaplică peste lumea deterministă echipele create și membrii reali adăugați la refresh.
for (const t of stored.created) {
  if (world.teams.some((w) => w.id === t.id)) continue
  world.teams.push(t)
  for (const id of t.member_ids) { const b = botById.get(id); if (b) b.team_id = t.id }
}
for (const t of world.teams) {
  const name = stored.renamed[t.id]
  if (name) t.name = name
}
for (const [userId, teamId] of Object.entries(stored.teamOf)) {
  const t = world.teams.find((w) => w.id === teamId)
  if (t && !t.member_ids.includes(userId)) t.member_ids.push(userId)
}
const persist = () => save(STATE_KEY, stored)

const latency = () => delay(150 + Math.random() * 250)

/**
 * „Poza” unui bot în mock: un cerc colorat cu un emoji (desenat, nu o poză reală). Doar cam jumătate
 * dintre boți au una, ca pe hartă să se vadă și jucătorii fără poză (cu inițiala).
 */
const BOT_FACES = ['😎', '🦊', '🐼', '🌻', '🎧', '🛹', '🍉', '🦄', '🐸', '🌈']
const BOT_BG = ['#7c3aed', '#db2777', '#0891b2', '#16a34a', '#ea580c', '#2563eb']
function botAvatar(id: string): string | null {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  if (h % 2) return null
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${BOT_BG[h % BOT_BG.length]}"/><text x="32" y="44" font-size="34" text-anchor="middle">${BOT_FACES[(h >>> 3) % BOT_FACES.length]}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function me(): Profile {
  const p = currentProfile()
  if (!p) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return p
}

/** Profilurile reale din mock (pentru numele membrilor). Doar utilizatorul curent e cunoscut aici. */
function memberInfo(id: string, self: Profile | null) {
  const b = botById.get(id)
  if (b) return { id, display_name: b.display_name, artists: b.artists, x: b.x, y: b.y, is_ghost: b.is_ghost }
  const pos = stored.positions[id]
  if (!pos) return null
  const isSelf = self?.id === id
  return {
    id, display_name: isSelf ? self.display_name : 'Participant', artists: isSelf ? self.artists : [],
    x: pos.x, y: pos.y, is_ghost: isSelf ? self.is_ghost : false,
  }
}

function toTeam(t: MockTeam, self: Profile): Team {
  const members = t.member_ids.map((id) => memberInfo(id, self)).filter((m): m is NonNullable<typeof m> => !!m)
  return {
    id: t.id, name: t.name, color: t.color, queue_id: t.queue_id, age_group: t.age_group, score: 0, icebreaker: null,
    members: members.map((m) => ({ user_id: m.id, display_name: m.display_name })),
    common_artists: commonArtists(members.map((m) => m.artists)),
    origin: 'matching', pending_invites: [],
  }
}

export const mapMock: MapApi = {
  async joinQueue(queueId: string, x: number, y: number) {
    await latency()
    const p = me()
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ApiError('BAD_INPUT', 'Coordonate invalide.')
    const q = queues.find((qq) => qq.id === queueId)
    if (!q || p.festival_id !== festival.id) throw new ApiError('WRONG_FESTIVAL', 'Coada nu e în festivalul tău.')
    if (!pointInPolygon([x, y], q.polygon)) throw new ApiError('NOT_IN_POLYGON', 'Punctul nu e în zona cozii.')
    stored.positions[p.id] = { queue_id: q.id, x: Math.round(x), y: Math.round(y) }
    persist()
    return { ok: true as const }
  },

  /** queue_density: doar numere, fără identități. */
  async getQueueDensity() {
    await latency()
    const tick = Math.floor(Date.now() / DENSITY_TICK_MS)
    return queues.map((q) => densityFor(q, world.bots.filter((b) => b.queue_id === q.id).length, tick))
  },

  /** team_markers: centrul echipei, doar grupa ta, fără ghost, niciodată poziții 14–15. */
  async getTeamMarkers() {
    await latency()
    const p = currentProfile()
    if (!p || p.age_group === '14_15' || p.festival_id !== festival.id) return []
    const out: TeamMarker[] = []
    for (const t of world.teams) {
      if (t.age_group !== p.age_group) continue
      const visible = t.member_ids
        .map((id) => memberInfo(id, p))
        .filter((m): m is NonNullable<typeof m> => !!m && !m.is_ghost)
      if (!visible.length) continue
      const [x, y] = centerOf(visible.map((m) => [m.x, m.y] as PixelTuple))
      out.push({ team_id: t.id, name: t.name, color: t.color, x, y, size: visible.length })
    }
    return out
  },

  /**
   * Jucătorii solo: oamenii (aici, boții) fără echipă din grupa ta, fără ghost, niciodată 14–15.
   * Poziția e anchor-ul cozii, nu punctul exact; apar cu numele și poza lor (unii boți au o „poză” desenată).
   */
  async getPlayerMarkers() {
    await latency()
    const p = currentProfile()
    if (!p || p.age_group === '14_15' || p.festival_id !== festival.id) return []
    const mine = new Set(p.artists)
    const out: PlayerMarker[] = []
    for (const b of world.bots) {
      if (b.team_id || b.is_ghost || b.age_group !== p.age_group) continue
      const q = queues.find((qq) => qq.id === b.queue_id)
      if (!q) continue
      out.push({
        user_id: b.id, name: b.display_name, avatar_url: botAvatar(b.id), queue_id: q.id, x: q.anchor[0], y: q.anchor[1],
        common: b.artists.filter((a) => mine.has(a)).length,
      })
    }
    return out.sort((a, b) => b.common - a.common || a.name.localeCompare(b.name))
  },

  /** teammate_positions: eu + colegii din echipa mea de pe hartă, fără ghost; nimic pentru 14–15. */
  async getTeammatePositions() {
    await latency()
    const p = currentProfile()
    if (!p || p.age_group === '14_15') return []
    const out: MemberPosition[] = []
    const mine = stored.positions[p.id]
    if (mine) out.push({ user_id: p.id, display_name: p.display_name, queue_id: mine.queue_id, x: mine.x, y: mine.y, is_me: true })
    const team = world.teams.find((w) => w.id === stored.teamOf[p.id])
    for (const id of team?.member_ids ?? []) {
      const b = botById.get(id)
      if (b && !b.is_ghost) out.push({ user_id: id, display_name: b.display_name, queue_id: b.queue_id, x: b.x, y: b.y, is_me: false })
    }
    return out
  },
}

/**
 * Match proposal pe lumea mock: filtru coadă + grupă înainte de scor, apoi Jaccard.
 * O propunere existentă poate primi un singur candidat; una nouă include 1–4 oameni solo.
 * E aici pentru că are nevoie de boții și pozițiile de pe hartă; features/team îl folosește în teamMock.
 */
function proposalForUser(proposal: StoredMatchProposal, self: Profile): TeamMatchProposal {
  return {
    id: proposal.id,
    team_name: proposal.team_name,
    color: proposal.color,
    queue_id: proposal.queue_id,
    age_group: proposal.age_group,
    created_by: proposal.created_by,
    created_by_name: proposal.created_by_name,
    members: proposal.member_ids.map((id) => {
      const member = memberInfo(id, self)
      return {
        user_id: id,
        display_name: member?.display_name ?? 'Participant',
        status: proposal.accepted_ids.includes(id) ? 'accepted' : 'pending',
      }
    }),
  }
}

function activeProposalFor(userId: string): StoredMatchProposal | undefined {
  return Object.values(stored.proposals).find((p) => p.active && p.participant_ids.includes(userId))
}

function expireProposals() {
  let changed = false
  for (const proposal of Object.values(stored.proposals)) {
    if (proposal.active && proposal.expires_at <= Date.now()) {
      proposal.active = false
      changed = true
    }
  }
  if (changed) persist()
}

function finishProposal(proposal: StoredMatchProposal, self: Profile): Team | null {
  if (!proposal.active || proposal.participant_ids.some((id) => !proposal.accepted_ids.includes(id))) return null
  let team = proposal.target_team_id
    ? world.teams.find((candidate) => candidate.id === proposal.target_team_id)
    : undefined
  const otherReservations = team
    ? Object.values(stored.proposals).filter((candidate) =>
        candidate.active && candidate.id !== proposal.id && candidate.target_team_id === team?.id,
      ).length
    : 0
  if (proposal.target_team_id && (!team || team.member_ids.length + otherReservations >= MAX_TEAM)) {
    proposal.active = false
    persist()
    return null
  }
  const isNewTeam = !proposal.target_team_id
  if (!team) {
    if (proposal.participant_ids.some((id) => stored.teamOf[id])) {
      proposal.active = false
      persist()
      return null
    }
    team = {
      id: `team-${world.teams.length + 1}`,
      name: proposal.team_name,
      color: proposal.color,
      queue_id: proposal.queue_id,
      age_group: proposal.age_group,
      member_ids: [],
    }
    world.teams.push(team)
  }
  for (const id of proposal.participant_ids) {
    if (!team.member_ids.includes(id)) team.member_ids.push(id)
    stored.teamOf[id] = team.id
    const bot = botById.get(id)
    if (bot) bot.team_id = team.id
  }
  if (isNewTeam) stored.created.push({ ...team, member_ids: [...team.member_ids] })
  proposal.active = false
  persist()
  return toTeam(team, self)
}

/** Scorul de potrivire ca match_score() de pe server: artiști + răspunsurile „despre tine”. */
function scoreOf(id: string, p: Profile) {
  const b = botById.get(id)
  if (b) return matchScore(b, p)
  return matchScore({ artists: memberInfo(id, p)?.artists ?? [] }, p)
}

/** Locurile ocupate într-o echipă: membri + cereri de intrare încă active. */
function takenSeats(t: MockTeam): number {
  return t.member_ids.length + Object.values(stored.proposals).filter(
    (proposal) => proposal.active && proposal.target_team_id === t.id,
  ).length
}

/** Verificările comune înainte de o propunere nouă; întoarce poziția ta în coadă. */
function checkCanPropose(p: Profile) {
  const pos = stored.positions[p.id]
  if (!pos) throw new ApiError('NOT_IN_QUEUE', 'Intră întâi într-o coadă.')
  if (stored.teamOf[p.id]) throw new ApiError('ALREADY_IN_TEAM', 'Ești deja într-o echipă.')
  if (p.is_ghost) throw new ApiError('FORBIDDEN', 'Ești în ghost mode. Dezactivează-l din „Eu” ca să intri într-o echipă.')
  return pos
}

/** Echipă nouă cu oameni liberi din coada ta. Nimeni nu intră până nu acceptă toți. */
export async function findTeamInMapWorld(name: string): Promise<TeamMatchProposal | null> {
  await latency()
  const p = me()
  expireProposals()
  const pending = activeProposalFor(p.id)
  if (pending) return proposalForUser(pending, p)
  const pos = checkCanPropose(p)
  // cine te-a refuzat (sau pe cine ai refuzat) în ultimele 30 de minute nu ți se mai propune
  const declinedPeople = new Set(recentDeclines(p.id).filter((d) => !d.target_team_id).flatMap((d) => d.member_ids))
  const partners = world.bots
    .filter((b) =>
      b.queue_id === pos.queue_id &&
      b.age_group === p.age_group &&
      !b.is_ghost &&
      !b.team_id &&
      !declinedPeople.has(b.id) &&
      !Object.values(stored.proposals).some((proposal) => proposal.active && proposal.participant_ids.includes(b.id)),
    )
    .sort((a, b) => matchScore(b, p) - matchScore(a, p))
    .slice(0, 4)
  if (!partners.length) return null
  const memberIds = [p.id, ...partners.map((b) => b.id)]
  const proposal: StoredMatchProposal = {
    id: `match-${uuid()}`,
    team_name: name,
    color: TEAM_COLORS[hashString(memberIds.join(',')) % TEAM_COLORS.length],
    queue_id: pos.queue_id,
    age_group: p.age_group,
    created_by: p.id,
    created_by_name: p.display_name,
    member_ids: memberIds,
    participant_ids: memberIds,
    accepted_ids: [],
    target_team_id: null,
    expires_at: Date.now() + 10 * 60 * 1000,
    active: true,
  }
  stored.proposals[proposal.id] = proposal
  persist()
  return proposalForUser(proposal, p)
}

/** Echipele din jur (grupa ta, cu loc, fără ghost): întâi cele de la coada ta, apoi cele mai apropiate. */
export async function nearbyTeamsInMapWorld(): Promise<NearbyTeam[]> {
  await latency()
  const p = me()
  expireProposals()
  const pos = stored.positions[p.id]
  const out: (NearbyTeam & { score: number })[] = []
  for (const t of world.teams) {
    if (t.age_group !== p.age_group || t.member_ids.includes(p.id) || !t.member_ids.length) continue
    if (takenSeats(t) >= MAX_TEAM) continue
    const members = t.member_ids.map((id) => memberInfo(id, p)).filter((m): m is NonNullable<typeof m> => !!m)
    if (members.some((m) => m.is_ghost)) continue
    const theirs = new Set(members.flatMap((m) => m.artists))
    const [x, y] = members.length ? centerOf(members.map((m) => [m.x, m.y] as PixelTuple)) : [NaN, NaN]
    const distance = p.age_group === '14_15' || !pos || !Number.isFinite(x) ? null : Math.round(Math.hypot(x - pos.x, y - pos.y))
    out.push({
      team_id: t.id,
      name: t.name,
      color: t.color,
      size: t.member_ids.length,
      queue_id: t.queue_id,
      queue_name: queues.find((q) => q.id === t.queue_id)?.name ?? null,
      same_queue: !!pos && t.queue_id === pos.queue_id,
      distance,
      common_artists: p.artists.filter((a) => theirs.has(a)).sort(),
      score: members.reduce((sum, m) => sum + scoreOf(m.id, p), 0) / Math.max(members.length, 1),
    })
  }
  return out
    .sort((a, b) =>
      Number(b.same_queue) - Number(a.same_queue) ||
      (a.distance ?? Infinity) - (b.distance ?? Infinity) ||
      b.score - a.score,
    )
    .slice(0, 12)
    .map(({ score: _score, ...team }) => team)
}

/** Cererea de a intra într-o echipă aleasă din listă: intri după ce accepți. */
export async function requestJoinTeamInMapWorld(teamId: string): Promise<TeamMatchProposal> {
  await latency()
  const p = me()
  expireProposals()
  const pending = activeProposalFor(p.id)
  if (pending) {
    if (pending.target_team_id !== teamId) throw new ApiError('BAD_INPUT', 'Ai deja o propunere în așteptare. Răspunde-i întâi.')
    return proposalForUser(pending, p)
  }
  const pos = checkCanPropose(p)
  const team = world.teams.find((t) => t.id === teamId)
  if (!team || team.age_group !== p.age_group || team.member_ids.some((id) => memberInfo(id, p)?.is_ghost)) {
    throw new ApiError('FORBIDDEN', 'Echipa nu mai e disponibilă.')
  }
  if (takenSeats(team) >= MAX_TEAM) throw new ApiError('TEAM_FULL', 'Echipa e deja plină.')
  const proposal: StoredMatchProposal = {
    id: `match-${uuid()}`,
    team_name: team.name,
    color: team.color,
    queue_id: pos.queue_id,
    age_group: p.age_group,
    created_by: p.id,
    created_by_name: p.display_name,
    member_ids: [...team.member_ids, p.id],
    participant_ids: [p.id],
    accepted_ids: [...team.member_ids],
    target_team_id: team.id,
    expires_at: Date.now() + 10 * 60 * 1000,
    active: true,
  }
  stored.proposals[proposal.id] = proposal
  persist()
  return proposalForUser(proposal, p)
}

export function getMatchProposalsInMapWorld(): TeamMatchProposal[] {
  expireProposals()
  const p = currentProfile()
  if (!p) return []
  return Object.values(stored.proposals)
    .filter((proposal) => proposal.active && proposal.participant_ids.includes(p.id))
    .map((proposal) => proposalForUser(proposal, p))
}

export function getMatchReservationCount(teamId: string): number {
  expireProposals()
  return Object.values(stored.proposals).filter(
    (proposal) => proposal.active && proposal.target_team_id === teamId,
  ).length
}

export function respondMatchProposalInMapWorld(proposalId: string, accept: boolean): Team | null {
  expireProposals()
  const p = me()
  const proposal = stored.proposals[proposalId]
  if (!proposal?.active || !proposal.participant_ids.includes(p.id)) {
    throw new ApiError('BAD_INPUT', 'Propunerea nu mai este disponibilă.')
  }
  if (!accept) {
    proposal.active = false
    proposal.declined_by = p.id
    proposal.declined_at = Date.now()
    persist()
    return null
  }
  if (!proposal.accepted_ids.includes(p.id)) proposal.accepted_ids.push(p.id)
  return finishProposal(proposal, p)
}

/** Mock bots accept after a short delay so the app can demonstrate the unanimous-consent flow. */
export function acceptMockMatchBots(proposalId: string): Team | null {
  expireProposals()
  const proposal = stored.proposals[proposalId]
  const p = currentProfile()
  if (!p || !proposal?.active) return null
  for (const id of proposal.participant_ids) {
    if (id !== proposal.created_by && botById.has(id) && !proposal.accepted_ids.includes(id)) {
      proposal.accepted_ids.push(id)
    }
  }
  return finishProposal(proposal, p)
}

export function renameTeamInMapWorld(teamId: string, name: string) {
  const team = world.teams.find((candidate) => candidate.id === teamId)
  if (team) team.name = name
  stored.renamed[teamId] = name
  const created = stored.created.find((candidate) => candidate.id === teamId)
  if (created) created.name = name
  persist()
}

/** Echipa utilizatorului curent din lumea mock (sau null). */
export async function getMyTeamInMapWorld(): Promise<Team | null> {
  await delay(50)
  const p = currentProfile()
  const id = p && stored.teamOf[p.id]
  const t = id ? world.teams.find((w) => w.id === id) : undefined
  return p && t ? toTeam(t, p) : null
}

/** Coada în care stă utilizatorul curent (după joinQueue) sau null. Folosit de mock-ul de echipă. */
/**
 * Echipele (de boți și cele create în mock) dintr-o grupă, pentru proiector: doar nume, culoare și câți
 * membri. Fără profil, deci fără filtrul pe ghost (pe server: public_leaderboard nu arată nici poziții).
 */
export function publicTeams(festivalId: string, ageGroup: string): { team_id: string; name: string; color: string; size: number }[] {
  if (festivalId !== festival.id) return []
  return world.teams
    .filter((t) => t.age_group === ageGroup && t.member_ids.length > 0)
    .map((t) => ({ team_id: t.id, name: t.name, color: t.color, size: t.member_ids.length }))
}

/**
 * Un jucător din lumea demo (bot), ca profil: pentru profilul colegilor și lista de prieteni.
 * null dacă id-ul nu e al unui bot de pe hartă.
 */
export function mapWorldPerson(id: string): (Profile & { avatar_url: string | null }) | null {
  const b = botById.get(id)
  if (!b) return null
  return {
    id: b.id, display_name: b.display_name, age_group: b.age_group, festival_id: festival.id as Profile['festival_id'],
    artists: b.artists, is_ghost: b.is_ghost, avatar_url: botAvatar(b.id),
    genres: b.genres, interests: b.interests, languages: b.languages, looking_for: b.looking_for,
    festival_vibe: b.festival_vibe, social_style: b.social_style, play_style: b.play_style,
  }
}

export function myQueuePosition(): { queue_id: string; x: number; y: number } | null {
  const p = currentProfile()
  return (p && stored.positions[p.id]) || null
}

/** leaveTeam în lumea hărții: utilizatorul iese din echipă, ca markerul și matching-ul să rămână corecte. */
export function leaveTeamInMapWorld() {
  const p = currentProfile()
  const teamId = p && stored.teamOf[p.id]
  if (!p || !teamId) return
  const t = world.teams.find((w) => w.id === teamId)
  if (t) t.member_ids = t.member_ids.filter((id) => id !== p.id)
  const created = stored.created.find((team) => team.id === teamId)
  if (created) created.member_ids = created.member_ids.filter((id) => id !== p.id)
  delete stored.teamOf[p.id]
  persist()
}
