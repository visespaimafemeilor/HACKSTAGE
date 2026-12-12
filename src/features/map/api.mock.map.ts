// Mock pentru hartă (FE-05/06). Joacă rolul SERVERULUI: aceleași reguli ca join-queue + RPC-urile de hartă din plan
// (point-in-polygon, filtre de vârstă, ghost). Boții și densitatea sunt deterministe (mock/world.ts, seed 42).
// Profilul curent vine din currentProfile() (features/user). Latență simulată 150–400 ms.

import { festival, queues } from '../../data/festivals/nibiru'
import { pointInPolygon } from '../../lib/geo'
import type { PixelTuple } from '../../lib/mapCoords'
import { hashString } from '../../lib/rng'
import type { Api } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import { ApiError, type MemberPosition, type PlayerMarker, type Profile, type Team, type TeamMarker } from '../../types'
import userArtists from '../user/data/artists.json'
import { currentProfile } from '../user/api.mock.user'
import {
  DENSITY_TICK_MS, TEAM_COLORS, TEAM_NAMES, centerOf, commonArtists, densityFor, generateWorld, jaccard,
  type MockTeam,
} from './mock/world'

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
}
const stored = load<Stored>(STATE_KEY, { positions: {}, teamOf: {}, created: [] })
// Reaplică peste lumea deterministă echipele create și membrii reali adăugați la refresh.
for (const t of stored.created) {
  if (world.teams.some((w) => w.id === t.id)) continue
  world.teams.push(t)
  for (const id of t.member_ids) { const b = botById.get(id); if (b) b.team_id = t.id }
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
 * match-queue pe lumea mock a hărții: oglinda lui match_user din plan (filtru coadă + grupă ÎNAINTE de scor,
 * apoi Jaccard; echipă existentă cu loc, altfel echipă nouă cu cei mai compatibili 1–4 oameni fără echipă).
 * E aici pentru că are nevoie de boții și pozițiile de pe hartă; features/team îl folosește în teamMock.
 */
export async function findTeamInMapWorld(): Promise<Team | null> {
  await latency()
  const p = me()
  const pos = stored.positions[p.id]
  if (!pos) throw new ApiError('NOT_IN_QUEUE', 'Intră întâi într-o coadă.')
  if (stored.teamOf[p.id]) throw new ApiError('ALREADY_IN_TEAM', 'Ești deja într-o echipă.')
  const artistsOf = (id: string) => memberInfo(id, p)?.artists ?? []

  const existing = world.teams
    .filter((t) => t.queue_id === pos.queue_id && t.age_group === p.age_group && t.member_ids.length < MAX_TEAM)
    .map((t) => ({ t, score: t.member_ids.reduce((s, id) => s + jaccard(artistsOf(id), p.artists), 0) / t.member_ids.length }))
    .sort((a, b) => b.score - a.score || b.t.member_ids.length - a.t.member_ids.length)[0]?.t
  if (existing) {
    existing.member_ids.push(p.id)
    stored.teamOf[p.id] = existing.id
    persist()
    return toTeam(existing, p)
  }

  const partners = world.bots
    .filter((b) => b.queue_id === pos.queue_id && b.age_group === p.age_group && !b.is_ghost && !b.team_id)
    .sort((a, b) => jaccard(b.artists, p.artists) - jaccard(a.artists, p.artists))
    .slice(0, 4)
  if (!partners.length) return null
  const h = hashString(partners.map((b) => b.id).join(','))
  const team: MockTeam = {
    id: `team-${world.teams.length + 1}`, name: TEAM_NAMES[h % TEAM_NAMES.length], color: TEAM_COLORS[h % TEAM_COLORS.length],
    queue_id: pos.queue_id, age_group: p.age_group, member_ids: partners.map((b) => b.id),
  }
  partners.forEach((b) => { b.team_id = team.id })
  world.teams.push(team)
  stored.created.push({ ...team, member_ids: [...team.member_ids] })
  team.member_ids.push(p.id)
  stored.teamOf[p.id] = team.id
  persist()
  return toTeam(team, p)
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
  delete stored.teamOf[p.id]
  persist()
}
