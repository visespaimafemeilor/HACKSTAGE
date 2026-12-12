import { uuid } from '../../lib/uuid'
// Mock pentru echipe (FE-07): echipa mea, icebreaker, raportare, prieteni și invitații.
// Matching-ul creează o propunere în lumea hărții; nimeni nu intră până când toți candidații acceptă.
// Boții acceptă cu întârziere ca demo-ul să arate același flux de consimțământ ca pe server.
// Profilul curent: currentProfile() din features/user/api.mock.user. Starea stă în localStorage.
//
// Regulile sunt aceleași ca pe server (vezi „Funcția de matching” din planul tehnic):
//   1. filtru strict ÎNAINTE de orice scor: același festival, aceeași coadă, aceeași grupă de vârstă;
//   2. oamenii în ghost mode nu intră în echipe noi;
//   3. se aleg cei mai compatibili 2–4 oameni fără echipă, după scorul Jaccard pe artiști;
//   4. artiștii comuni sunt cei pe care îi au cel puțin doi membri.
//
// Echipe din prieteni (origin = 'friends'):
//   - prietenii se adaugă prin cod și doar din același festival + aceeași grupă de vârstă
//     (aceeași regulă de siguranță: un minor nu ajunge în echipă cu un adult);
//   - cine creează echipa își invită prietenii; un prieten intră doar dacă acceptă;
//   - maximum 6 oameni, iar invitațiile în așteptare ocupă și ele loc;
//   - matching-ul nu bagă străini într-o echipă de prieteni.

import { emitMockChange } from '../../lib/realtime'
import type { Api, Unsubscribe } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import {
  ApiError,
  TEAM_MAX,
  TEAM_NAME_MAX,
  TEAM_NAME_MIN,
  type Friend,
  type Profile,
  type Team,
  type TeamInvite,
} from '../../types'
import { currentProfile } from '../user/api.mock.user'
import {
  acceptMockMatchBots,
  findTeamInMapWorld,
  mapWorldPerson,
  nearbyTeamsInMapWorld,
  requestJoinTeamInMapWorld,
  getMatchReservationCount,
  getMatchProposalsInMapWorld,
  leaveTeamInMapWorld,
  myQueuePosition,
  renameTeamInMapWorld,
  respondMatchProposalInMapWorld,
} from '../map/api.mock.map'
import { BOT_WITH_TEAM_INDEX, BOTS, botIndex, friendCode } from './data/bots'
import { dropFriendReqs, loadFriendReqs, saveFriendReqs } from './mockFriendRequests'

/** Prietenul-bot acceptă cererea trimisă după cod după câteva secunde. */
const FRIEND_REQUEST_ACCEPT_MS = 2500

export type TeamApi = Pick<
  Api,
  | 'findTeam'
  | 'nearbyTeams'
  | 'requestJoinTeam'
  | 'getMatchProposals'
  | 'respondMatchProposal'
  | 'getMyTeam'
  | 'leaveTeam'
  | 'renameTeam'
  | 'reportUser'
  | 'onTeam'
  | 'getFriendCode'
  | 'getFriends'
  | 'addFriend'
  | 'removeFriend'
  | 'createTeam'
  | 'inviteToTeam'
  | 'getInvites'
  | 'respondInvite'
>

const TEAMS_KEY = 'qu.teams' // profileId -> echipa lui (în mock, doar echipa ta contează)
const REPORTS_KEY = 'qu.reports'
const FRIENDS_KEY = 'qu.friends' // profileId -> id-urile prietenilor
const INVITES_KEY = 'qu.invites' // profileId -> invitațiile primite

/** coada unei echipe de prieteni create înainte ca vreunul să intre într-o coadă */
const NO_QUEUE = 'fara-coada'
const MAX_TEAM = TEAM_MAX
const FRIEND_ACCEPT_DELAY_MS = 2000 // un prieten-bot acceptă invitația după 2 s
const FRIEND_INVITES_YOU_DELAY_MS = 3000 // botul „cu gașca lui” te invită după 3 s
const ICEBREAKER_DELAY_MS = 1500
const MATCH_BOT_ACCEPT_DELAY_MS = 1200

const TEAM_COLORS = ['#E4572E', '#29B6F6', '#7CB342', '#FFB300', '#AB47BC', '#26A69A', '#EC407A', '#5C6BC0']
const scheduledMatchAccepts = new Set<string>()

// Rezerva pentru icebreaker (PA-03 face varianta cu LLM). Ton pentru adolescenți: fără alcool,
// droguri, sex, politică.
const ICEBREAKERS_ONE: ((a: string) => string)[] = [
  (a) => `Care e piesa de la ${a} pe care o știți toți pe de rost?`,
  (a) => `Dacă ${a} v-ar chema pe scenă, ce piesă ați cere?`,
  (a) => `Care a fost primul concert la care ați fost? A fost cineva și la ${a}?`,
]
// doar când există cel puțin doi artiști comuni (altfel ar ieși „Travis Scott × Travis Scott”)
const ICEBREAKERS_TWO: ((a: string, b: string) => string)[] = [
  (a, b) => `${a} sau ${b}: pe cine ați vrea să vedeți primul pe scenă și de ce?`,
  (a, b) => `Imaginați-vă un featuring ${a} × ${b}. Cum s-ar numi piesa?`,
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

function cleanTeamName(name: string): string {
  const clean = name.trim().replace(/\s+/g, ' ')
  if (clean.length < TEAM_NAME_MIN || clean.length > TEAM_NAME_MAX) {
    throw new ApiError('BAD_INPUT', `Numele echipei trebuie să aibă între ${TEAM_NAME_MIN} și ${TEAM_NAME_MAX} caractere.`)
  }
  return clean
}

function scheduleMatchBotAccept(proposalId: string, me: Profile) {
  if (scheduledMatchAccepts.has(proposalId)) return
  scheduledMatchAccepts.add(proposalId)
  setTimeout(() => {
    const team = acceptMockMatchBots(proposalId)
    if (team) {
      saveMyTeam(me.id, team)
      scheduleFollowUps(me, team)
    }
    scheduledMatchAccepts.delete(proposalId)
  }, MATCH_BOT_ACCEPT_DELAY_MS)
}

async function cancelMyMatchProposals() {
  for (const proposal of getMatchProposalsInMapWorld()) {
    await respondMatchProposalInMapWorld(proposal.id, false)
  }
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

/** Coada aleasă pe hartă (joinQueue). Echipele de prieteni nu cer o coadă: au venit împreună. */
function myQueue(): string {
  return myQueuePosition()?.queue_id ?? NO_QUEUE
}

function requireMe(): Profile {
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return me
}

function loadTeams(): Record<string, Team> {
  const teams = load<Record<string, Team>>(TEAMS_KEY, {})
  // echipele salvate înainte de prieteni nu au câmpurile noi
  for (const t of Object.values(teams)) {
    t.origin ??= 'matching'
    t.pending_invites ??= []
  }
  return teams
}

function saveMyTeam(meId: string, team: Team | null) {
  const teams = loadTeams()
  const before = teams[meId] ?? null
  if (team) teams[meId] = team
  else delete teams[meId]
  save(TEAMS_KEY, teams)
  emit(team)
  // ce ar trimite Postgres Changes (src/lib/realtime.ts): intrarea mea în echipă = insert în
  // team_members; orice schimbare a echipei (membri, icebreaker, scor) = update pe rândul din teams
  if (team && before?.id !== team.id) emitMockChange('team_members', 'INSERT', { user_id: meId, team_id: team.id })
  const festival_id = currentProfile()?.festival_id
  if (team) emitMockChange('teams', 'UPDATE', { id: team.id, festival_id, score: team.score, icebreaker: team.icebreaker })
  if (before && before.id !== team?.id) emitMockChange('teams', 'UPDATE', { id: before.id, festival_id })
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
  // icebreaker-ul are sens doar când sunteți cel puțin doi
  if (team.icebreaker === null && team.members.length >= 2 && !scheduled.has(`ice:${team.id}`)) {
    scheduled.add(`ice:${team.id}`)
    setTimeout(() => {
      const current = loadTeams()[me.id]
      if (!current || current.id !== team.id || current.icebreaker) return
      const [a, b] = current.common_artists
      const text = !a
        ? ICEBREAKER_NO_COMMON
        : b && Math.random() < 0.5
          ? randomOf(ICEBREAKERS_TWO)(a, b)
          : randomOf(ICEBREAKERS_ONE)(a)
      saveMyTeam(me.id, { ...current, icebreaker: text })
    }, ICEBREAKER_DELAY_MS)
  }

}

/** Folosit de mock-ul de battle: la finalul battle-ului, scorul se adaugă în teams.score. */
export function addTeamScore(points: number) {
  const me = currentProfile()
  const team = me && loadTeams()[me.id]
  if (!me || !team) return
  saveMyTeam(me.id, { ...team, score: team.score + points })
}

// ── prieteni și invitații ────────────────────────────────────────────────

interface StoredInvite extends TeamInvite {
  member_ids: string[]
}

/** Prietenii din mock (id-uri), pentru cererile de prietenie din api.mock.friends.ts. */
export function myFriendIds(meId: string): string[] {
  return load<Record<string, string[]>>(FRIENDS_KEY, {})[meId] ?? []
}

export function saveFriendIds(meId: string, ids: string[]) {
  const all = load<Record<string, string[]>>(FRIENDS_KEY, {})
  all[meId] = ids
  save(FRIENDS_KEY, all)
}

function myInvites(meId: string): StoredInvite[] {
  return load<Record<string, StoredInvite[]>>(INVITES_KEY, {})[meId] ?? []
}

function saveInvites(meId: string, list: StoredInvite[]) {
  const all = load<Record<string, StoredInvite[]>>(INVITES_KEY, {})
  all[meId] = list
  save(INVITES_KEY, all)
}

/** Aceeași regulă ca la matching: prieteni doar din același festival și aceeași grupă. */
function sameGroup(me: Profile, other: Profile) {
  return other.festival_id === me.festival_id && other.age_group === me.age_group
}

function toFriend(bot: Profile, team: Team | null): Friend {
  const inMyTeam = !!team?.members.some((m) => m.user_id === bot.id)
  return { user_id: bot.id, display_name: bot.display_name, in_team: inMyTeam || botIndex(bot) === BOT_WITH_TEAM_INDEX }
}

/** Prietenul-bot invitat acceptă după câteva secunde (dacă invitația și locul încă există). */
function scheduleFriendAccept(me: Profile, teamId: string, friendId: string) {
  setTimeout(() => {
    const team = loadTeams()[me.id]
    if (!team || team.id !== teamId || !team.pending_invites.some((p) => p.user_id === friendId)) return
    const fresh = currentProfile() ?? me
    const friend = memberProfile(friendId, fresh)
    if (!friend) return
    // Membrii din matching sunt boții hărții (nu-i avem aici cu artiști): îi păstrăm cum sunt și
    // recalculăm artiștii comuni din ce știm, fără să-i pierdem pe cei calculați deja.
    const known = [...team.members.map((m) => memberProfile(m.user_id, fresh)), friend].filter((m): m is Profile => !!m)
    const next: Team = {
      ...team,
      members: [...team.members, { user_id: friend.id, display_name: friend.display_name }],
      common_artists: [...new Set([...team.common_artists, ...commonArtists(known)])],
      pending_invites: team.pending_invites.filter((p) => p.user_id !== friendId),
    }
    saveMyTeam(me.id, next)
    scheduleFollowUps(fresh, next)
  }, FRIEND_ACCEPT_DELAY_MS)
}

/** Botul „cu gașca lui” te invită în echipa lui, ca să poți încerca și partea de acceptare. */
function scheduleInviteFrom(me: Profile, bot: Profile) {
  setTimeout(() => {
    if (loadTeams()[me.id] || !myFriendIds(me.id).includes(bot.id)) return
    const list = myInvites(me.id)
    const teamId = `friends-${bot.id}`
    if (list.some((i) => i.team_id === teamId)) return
    // gașca lui: el și încă doi oameni din aceeași grupă
    const mates = BOTS.filter((b) => sameGroup(me, b) && b.id !== bot.id && !b.is_ghost).slice(3, 5)
    const member_ids = [bot.id, ...mates.map((m) => m.id)]
    list.push({
      team_id: teamId,
      team_name: `Gașca lui ${bot.display_name}`,
      color: '#26A69A',
      from_name: bot.display_name,
      members_count: member_ids.length,
      member_ids,
    })
    saveInvites(me.id, list)
  }, FRIEND_INVITES_YOU_DELAY_MS)
}

// ── implementarea contractului ───────────────────────────────────────────

export const teamMock: TeamApi = {
  async findTeam(name: string) {
    await delay(150)
    const me = requireMe()
    if (loadTeams()[me.id]) throw new ApiError('ALREADY_IN_TEAM', 'Ești deja într-o echipă.')
    const proposal = await findTeamInMapWorld(cleanTeamName(name))
    if (proposal) scheduleMatchBotAccept(proposal.id, me)
    return proposal
  },

  async nearbyTeams() {
    requireMe()
    return nearbyTeamsInMapWorld()
  },

  async requestJoinTeam(teamId: string) {
    const me = requireMe()
    if (loadTeams()[me.id]) throw new ApiError('ALREADY_IN_TEAM', 'Ești deja într-o echipă.')
    return requestJoinTeamInMapWorld(teamId)
  },

  async getMatchProposals() {
    await delay(100)
    const me = currentProfile()
    if (!me) return []
    const proposals = getMatchProposalsInMapWorld()
    proposals.forEach((proposal) => scheduleMatchBotAccept(proposal.id, me))
    return proposals
  },

  async respondMatchProposal(proposalId: string, accept: boolean) {
    await delay(200)
    const me = requireMe()
    const team = respondMatchProposalInMapWorld(proposalId, accept)
    if (team) {
      saveMyTeam(me.id, team)
      scheduleFollowUps(me, team)
    }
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
    leaveTeamInMapWorld()
    saveMyTeam(me.id, null)
  },

  async renameTeam(name: string) {
    await delay(200)
    const me = requireMe()
    const team = loadTeams()[me.id]
    if (!team) throw new ApiError('FORBIDDEN', 'Nu ești într-o echipă.')
    const renamed = { ...team, name: cleanTeamName(name) }
    renameTeamInMapWorld(team.id, renamed.name)
    saveMyTeam(me.id, renamed)
    return renamed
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

  // ── prieteni ──────────────────────────────────────────────────────────

  async getFriendCode() {
    await delay(50)
    return friendCode(requireMe().id)
  },

  async getFriends() {
    await delay(100)
    const me = requireMe()
    const team = loadTeams()[me.id] ?? null
    return myFriendIds(me.id)
      .map((id) => BOTS.find((b) => b.id === id) ?? mapWorldPerson(id))
      .filter((b): b is Profile => !!b)
      .map((b) => toFriend(b, team))
  },

  async addFriend(code: string) {
    await delay(250)
    const me = requireMe()
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
    const normalized = clean.startsWith('QU') ? `QU-${clean.slice(2)}` : `QU-${clean}`
    if (!/^QU-[A-Z0-9]{4}$/.test(normalized)) throw new ApiError('BAD_INPUT', 'Codul are forma QU-XXXX.')
    if (normalized === friendCode(me.id)) throw new ApiError('BAD_INPUT', 'Ăsta e codul tău. Cere-l pe al prietenului.')

    const bot = BOTS.find((b) => friendCode(b.id) === normalized)
    if (!bot) throw new ApiError('BAD_INPUT', 'Nu am găsit pe nimeni cu codul ăsta.')
    // Mesajul nu spune grupa celuilalt: nu dezvăluim vârsta nimănui.
    if (!sameGroup(me, bot)) {
      throw new ApiError(
        'FORBIDDEN',
        'Codul e al cuiva de la alt festival sau din altă grupă de vârstă. Din motive de siguranță, prietenii trebuie să fie din aceeași grupă.',
      )
    }

    // ca pe server (add_friend): cerere în așteptare, prieteni doar dacă celălalt acceptă
    const befriend = () => {
      if (!myFriendIds(me.id).includes(bot.id)) saveFriendIds(me.id, [...myFriendIds(me.id), bot.id])
      dropFriendReqs(me.id, bot.id)
      if (botIndex(bot) === BOT_WITH_TEAM_INDEX) scheduleInviteFrom(me, bot)
    }
    if (myFriendIds(me.id).includes(bot.id)) return { status: 'friends', display_name: bot.display_name } as const
    if (loadFriendReqs().some((r) => r.from === bot.id && r.to === me.id)) {
      befriend()
      return { status: 'friends', display_name: bot.display_name } as const
    }
    if (!loadFriendReqs().some((r) => r.from === me.id && r.to === bot.id)) {
      saveFriendReqs([...loadFriendReqs(), { from: me.id, to: bot.id, declined: false, created_at: new Date().toISOString() }])
      // în demo, prietenul acceptă după câteva secunde
      setTimeout(() => {
        if (loadFriendReqs().some((r) => r.from === me.id && r.to === bot.id)) befriend()
      }, FRIEND_REQUEST_ACCEPT_MS)
    }
    return { status: 'sent', display_name: bot.display_name } as const
  },

  async removeFriend(userId: string) {
    await delay(150)
    const me = requireMe()
    saveFriendIds(
      me.id,
      myFriendIds(me.id).filter((id) => id !== userId),
    )
    // ca pe server: ștergerea prieteniei șterge și cererile vechi
    dropFriendReqs(me.id, userId)
    const team = loadTeams()[me.id]
    if (team?.pending_invites.some((p) => p.user_id === userId)) {
      saveMyTeam(me.id, { ...team, pending_invites: team.pending_invites.filter((p) => p.user_id !== userId) })
    }
  },

  // ── echipe din prieteni ───────────────────────────────────────────────

  async createTeam(name: string) {
    await delay(300)
    const me = requireMe()
    if (loadTeams()[me.id]) throw new ApiError('ALREADY_IN_TEAM', 'Ești deja într-o echipă.')
    const clean = cleanTeamName(name)
    await cancelMyMatchProposals()
    const team = withMembers(
      {
        id: uuid(),
        name: clean,
        color: randomOf(TEAM_COLORS),
        queue_id: myQueue(),
        age_group: me.age_group,
        score: 0,
        icebreaker: null,
        members: [],
        common_artists: [],
        origin: 'friends',
        pending_invites: [],
      },
      [me],
    )
    saveMyTeam(me.id, team)
    return team
  },

  async inviteToTeam(userId: string) {
    await delay(250)
    const me = requireMe()
    const team = loadTeams()[me.id]
    if (!team) throw new ApiError('FORBIDDEN', 'Creează mai întâi o echipă sau intră într-una.')
    if (!myFriendIds(me.id).includes(userId)) throw new ApiError('FORBIDDEN', 'Poți invita doar oameni din lista ta de prieteni.')
    const bot = BOTS.find((b) => b.id === userId)
    // verificarea de siguranță se repetă la invitație: lista de prieteni poate fi veche
    if (!bot || !sameGroup(me, bot)) throw new ApiError('FORBIDDEN', 'Poți invita doar prieteni din grupa ta de vârstă.')
    if (team.members.some((m) => m.user_id === userId)) throw new ApiError('BAD_INPUT', `${bot.display_name} e deja în echipă.`)
    if (team.pending_invites.some((p) => p.user_id === userId)) {
      throw new ApiError('BAD_INPUT', `L-ai invitat deja pe ${bot.display_name}.`)
    }
    if (botIndex(bot) === BOT_WITH_TEAM_INDEX) throw new ApiError('BAD_INPUT', `${bot.display_name} e deja în altă echipă.`)
    if (team.members.length + team.pending_invites.length + getMatchReservationCount(team.id) >= MAX_TEAM) {
      throw new ApiError('TEAM_FULL', `Echipa are deja ${MAX_TEAM} locuri ocupate (membri și invitații).`)
    }
    const next = { ...team, pending_invites: [...team.pending_invites, { user_id: bot.id, display_name: bot.display_name }] }
    saveMyTeam(me.id, next)
    scheduleFriendAccept(me, team.id, bot.id)
    return next
  },

  async getInvites() {
    await delay(100)
    const me = currentProfile()
    if (!me) return []
    return myInvites(me.id).map((i) => ({
      team_id: i.team_id,
      team_name: i.team_name,
      color: i.color,
      from_name: i.from_name,
      members_count: i.members_count,
    }))
  },

  async respondInvite(teamId: string, accept: boolean) {
    await delay(250)
    const me = requireMe()
    const list = myInvites(me.id)
    const invite = list.find((i) => i.team_id === teamId)
    if (!invite) throw new ApiError('BAD_INPUT', 'Invitația nu mai există.')
    saveInvites(
      me.id,
      list.filter((i) => i.team_id !== teamId),
    )
    if (!accept) return null
    if (loadTeams()[me.id]) throw new ApiError('ALREADY_IN_TEAM', 'Ieși mai întâi din echipa ta ca să intri în alta.')
    if (invite.member_ids.length + 1 + getMatchReservationCount(teamId) > MAX_TEAM) {
      throw new ApiError('TEAM_FULL', 'Echipa s-a umplut între timp.')
    }
    await cancelMyMatchProposals()

    const members = [...invite.member_ids.map((id) => BOTS.find((b) => b.id === id)), me].filter((m): m is Profile => !!m)
    const team = withMembers(
      {
        id: invite.team_id,
        name: invite.team_name,
        color: invite.color,
        queue_id: myQueue(),
        age_group: me.age_group,
        score: 0,
        icebreaker: null,
        members: [],
        common_artists: [],
        origin: 'friends',
        pending_invites: [],
      },
      members,
    )
    saveMyTeam(me.id, team)
    scheduleFollowUps(me, team)
    return team
  },
}
