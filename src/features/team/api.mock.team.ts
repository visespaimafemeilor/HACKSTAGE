// Mock pentru echipe (FE-07): oglinda funcției SQL match_user + Realtime pe tabelul teams.
// Profilul curent: currentProfile() din features/user/api.mock.user. Starea stă în localStorage.
//
// Regulile sunt aceleași ca pe server (vezi „Funcția de matching” din planul tehnic):
//   1. filtru strict ÎNAINTE de orice scor: același festival, aceeași coadă, aceeași grupă de vârstă;
//   2. oamenii în ghost mode nu intră în echipe noi;
//   3. se aleg cei mai compatibili 2–4 oameni fără echipă, după scorul Jaccard pe artiști;
//   4. artiștii comuni sunt cei pe care îi au cel puțin doi membri.

import type { Api, Unsubscribe } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import { ApiError, type Profile, type Team } from '../../types'
import { currentProfile } from '../user/api.mock.user'
import { BOTS } from './data/bots'

export type TeamApi = Pick<Api, 'findTeam' | 'getMyTeam' | 'leaveTeam' | 'reportUser' | 'onTeam'>

const TEAMS_KEY = 'qu.teams' // profileId -> echipa lui (în mock, doar echipa ta contează)
const REPORTS_KEY = 'qu.reports'
const POSITION_KEY = 'qu.position' // o va scrie mock-ul hărții la joinQueue (FE-05)

/** Până există harta, toată lumea stă la coada asta. */
const DEFAULT_QUEUE = 'poarta-2'
const MAX_TEAM = 6
const ICEBREAKER_DELAY_MS = 1500
const LATE_JOIN_DELAY_MS = 8000

const TEAM_NAMES = [
  'Basul Rebel', 'Refren Infinit', 'Drop-ul Perfect', 'Ritm de Coadă', 'Echipa Encore', 'Volum Maxim',
  'Ultimul Rând', 'Backstage Crew', 'Beat Hunters', 'Mosh Pit Mic', 'Sunet de Plajă', 'Lumini de Scenă',
]
const TEAM_COLORS = ['#E4572E', '#29B6F6', '#7CB342', '#FFB300', '#AB47BC', '#26A69A', '#EC407A', '#5C6BC0']

// Rezerva pentru icebreaker (PA-03 face varianta cu LLM). Ton pentru adolescenți: fără alcool,
// droguri, sex, politică.
const ICEBREAKERS: ((a: string, b: string) => string)[] = [
  (a) => `Care e piesa de la ${a} pe care o știți toți pe de rost?`,
  (a, b) => `${a} sau ${b}: pe cine ați vrea să vedeți primul pe scenă și de ce?`,
  (a) => `Dacă ${a} v-ar chema pe scenă, ce piesă ați cere?`,
  (a, b) => `Imaginați-vă un featuring ${a} × ${b}. Cum s-ar numi piesa?`,
  (a) => `Care a fost primul concert la care ați fost? A fost cineva și la ${a}?`,
]
const ICEBREAKER_NO_COMMON = 'Fiecare spune un artist pe care ceilalți nu-l știu încă. Cine are cea mai ciudată alegere?'

// ── utilitare ────────────────────────────────────────────────────────────

/** Jaccard = artiști comuni / artiști distincți în total (0 = nimic comun, 1 = identici). */
export function jaccard(a: string[], b: string[]): number {
  const A = new Set(a)
  const B = new Set(b)
  const common = [...A].filter((x) => B.has(x)).length
  const total = new Set([...A, ...B]).size
  return total === 0 ? 0 : common / total
}

/** Artiștii pe care îi au cel puțin doi membri, cei mai populari primii. */
function commonArtists(members: Profile[]): string[] {
  const count = new Map<string, number>()
  for (const m of members) for (const a of new Set(m.artists)) count.set(a, (count.get(a) ?? 0) + 1)
  return [...count.entries()]
    .filter(([, n]) => n >= 2)
    .sort((x, y) => y[1] - x[1])
    .map(([a]) => a)
}

function randomOf<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)]
}

function myQueue(): string {
  // TODO(FE-05): când harta salvează poziția, aruncă NOT_IN_QUEUE dacă lipsește.
  return load<{ queue_id: string } | null>(POSITION_KEY, null)?.queue_id ?? DEFAULT_QUEUE
}

function requireMe(): Profile {
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return me
}

function loadTeams(): Record<string, Team> {
  return load<Record<string, Team>>(TEAMS_KEY, {})
}

function saveMyTeam(meId: string, team: Team | null) {
  const teams = loadTeams()
  if (team) teams[meId] = team
  else delete teams[meId]
  save(TEAMS_KEY, teams)
  emit(team)
}

/** Profilul complet al unui membru (tu sau un bot), ca să putem recalcula artiștii comuni. */
function memberProfile(userId: string, me: Profile): Profile | undefined {
  return userId === me.id ? me : BOTS.find((b) => b.id === userId)
}

function withMembers(team: Team, members: Profile[]): Team {
  return {
    ...team,
    members: members.map((m) => ({ user_id: m.id, display_name: m.display_name })),
    common_artists: commonArtists(members),
  }
}

// ── „Realtime”: cine ascultă schimbările echipei ─────────────────────────

const listeners = new Set<(team: Team | null) => void>()
function emit(team: Team | null) {
  for (const cb of listeners) cb(team)
}

// Timere pornite o singură dată per echipă (icebreaker, un om care vine mai târziu).
const scheduled = new Set<string>()

function scheduleFollowUps(me: Profile, team: Team) {
  if (team.icebreaker === null && !scheduled.has(`ice:${team.id}`)) {
    scheduled.add(`ice:${team.id}`)
    setTimeout(() => {
      const current = loadTeams()[me.id]
      if (!current || current.id !== team.id || current.icebreaker) return
      const [a, b] = current.common_artists
      const text = a ? randomOf(ICEBREAKERS)(a, b ?? a) : ICEBREAKER_NO_COMMON
      saveMyTeam(me.id, { ...current, icebreaker: text })
    }, ICEBREAKER_DELAY_MS)
  }

  // Simulează Realtime: după câteva secunde mai vine cineva compatibil în echipă (dacă e loc).
  if (!scheduled.has(`join:${team.id}`)) {
    scheduled.add(`join:${team.id}`)
    setTimeout(() => {
      const current = loadTeams()[me.id]
      if (!current || current.id !== team.id || current.members.length >= MAX_TEAM) return
      const fresh = currentProfile() ?? me
      const [next] = candidates(fresh, current.queue_id, new Set(current.members.map((m) => m.user_id)))
      if (!next) return
      const members = [...current.members.map((m) => memberProfile(m.user_id, fresh)).filter((m): m is Profile => !!m), next]
      saveMyTeam(me.id, withMembers(current, members))
    }, LATE_JOIN_DELAY_MS)
  }
}

/** Oamenii din aceeași coadă care pot intra în echipă cu `me`, cei mai compatibili primii. */
function candidates(me: Profile, queueId: string, exclude: Set<string>): Profile[] {
  // În mock toți boții stau la coada implicită; pe server filtrul e pe positions.queue_id.
  if (queueId !== DEFAULT_QUEUE) return []
  return BOTS.filter(
    (b) =>
      // filtrul de siguranță vine primul: un minor nu ajunge niciodată cu un adult
      b.festival_id === me.festival_id &&
      b.age_group === me.age_group &&
      !b.is_ghost &&
      !exclude.has(b.id),
  ).sort((x, y) => jaccard(y.artists, me.artists) - jaccard(x.artists, me.artists))
}

/** Folosit de mock-ul de battle: la finalul battle-ului, scorul se adaugă în teams.score. */
export function addTeamScore(points: number) {
  const me = currentProfile()
  const team = me && loadTeams()[me.id]
  if (!me || !team) return
  saveMyTeam(me.id, { ...team, score: team.score + points })
}

// ── implementarea contractului ───────────────────────────────────────────

export const teamMock: TeamApi = {
  async findTeam() {
    await delay(600)
    const me = requireMe()
    if (loadTeams()[me.id]) throw new ApiError('ALREADY_IN_TEAM', 'Ești deja într-o echipă.')
    if (me.is_ghost) {
      throw new ApiError('FORBIDDEN', 'Ești în ghost mode. Dezactivează-l din „Eu” ca să intri într-o echipă.')
    }

    const queueId = myQueue()
    const partners = candidates(me, queueId, new Set([me.id])).slice(0, 4)
    if (partners.length === 0) return null

    const team = withMembers(
      {
        id: crypto.randomUUID(),
        name: randomOf(TEAM_NAMES),
        color: randomOf(TEAM_COLORS),
        queue_id: queueId,
        age_group: me.age_group,
        score: 0,
        icebreaker: null,
        members: [],
        common_artists: [],
      },
      [me, ...partners],
    )
    saveMyTeam(me.id, team)
    scheduleFollowUps(me, team)
    return team
  },

  async getMyTeam() {
    await delay(150)
    const me = currentProfile()
    if (!me) return null
    const team = loadTeams()[me.id] ?? null
    if (team) scheduleFollowUps(me, team)
    return team
  },

  async leaveTeam() {
    await delay(200)
    const me = requireMe()
    saveMyTeam(me.id, null)
  },

  async reportUser(userId: string, reason: string) {
    await delay(200)
    const me = requireMe()
    const team = loadTeams()[me.id]
    if (!team || !team.members.some((m) => m.user_id === userId) || userId === me.id) {
      throw new ApiError('BAD_INPUT', 'Poți raporta doar un coleg din echipa ta.')
    }
    const text = reason.trim()
    if (!text) throw new ApiError('BAD_INPUT', 'Alege un motiv.')
    const reports = load<unknown[]>(REPORTS_KEY, [])
    reports.push({ reporter: me.id, user_id: userId, team_id: team.id, reason: text, at: new Date().toISOString() })
    save(REPORTS_KEY, reports)
  },

  onTeam(cb: (team: Team | null) => void): Unsubscribe {
    listeners.add(cb)
    return () => listeners.delete(cb)
  },
}
