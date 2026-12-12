// Echipa pe Supabase (BE-06): findTeam prin RPC-ul match_queue din
// supabase/migrations/20261212150000_match.sql. Aceleași tipuri și erori ca api.mock.team.ts
// (NOT_IN_QUEUE, ALREADY_IN_TEAM, FORBIDDEN pentru ghost, UNAUTHENTICATED).
// Restul funcțiilor de echipă rămân pe mock până au backend.
import { supabase } from '../../lib/supabase'
import { toApiError } from '../../services/supabase-errors'
import type { Api, Unsubscribe } from '../../services/api'
import { ApiError, type AgeGroup, type Team } from '../../types'
import { friendCode } from './data/bots'
import { teamMock } from './api.mock.team'

export type TeamSupabaseApi = Pick<
  Api,
  | 'findTeam'
  | 'getMyTeam'
  | 'leaveTeam'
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

function commonArtists(profiles: { artists: string[] }[]): string[] {
  const count = new Map<string, number>()
  for (const profile of profiles) {
    for (const artist of new Set(profile.artists ?? [])) count.set(artist, (count.get(artist) ?? 0) + 1)
  }
  return [...count.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([artist]) => artist)
}

async function requireUid(): Promise<string> {
  const { data } = await supabase().auth.getSession()
  const uid = data.session?.user.id
  if (!uid) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return uid
}

async function fetchMyTeam(): Promise<Team | null> {
  const uid = await requireUid()

  const { data: membership, error: membershipError } = await supabase()
    .from('team_members')
    .select('team_id')
    .eq('user_id', uid)
    .maybeSingle()
  if (membershipError) throw toApiError(membershipError)
  if (!membership) return null

  const teamId = membership.team_id as string
  const { data: team, error: teamError } = await supabase()
    .from('teams')
    .select('id, name, color, queue_id, age_group, score, icebreaker')
    .eq('id', teamId)
    .maybeSingle()
  if (teamError) throw toApiError(teamError)
  if (!team) return null

  const { data: memberRows, error: membersError } = await supabase()
    .from('team_members')
    .select('user_id')
    .eq('team_id', teamId)
  if (membersError) throw toApiError(membersError)

  const ids = (memberRows ?? []).map((row) => row.user_id as string)
  let profiles: { id: string; display_name: string; artists: string[] }[] = []
  if (ids.length > 0) {
    const { data, error } = await supabase().from('profiles').select('id, display_name, artists').in('id', ids)
    if (error) throw toApiError(error)
    profiles = (data ?? []) as { id: string; display_name: string; artists: string[] }[]
  }

  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]))
  const members = ids.map((id) => ({
    user_id: id,
    display_name: profilesById.get(id)?.display_name ?? 'Membru',
  }))

  if (!team.icebreaker && members.length >= 2) {
    void supabase().functions.invoke('icebreaker', { body: { teamId } }).catch(() => {})
  }

  return {
    id: team.id as string,
    name: team.name as string,
    color: team.color as string,
    queue_id: team.queue_id as string,
    age_group: team.age_group as AgeGroup,
    score: (team.score as number) ?? 0,
    icebreaker: (team.icebreaker as string | null) ?? null,
    members,
    common_artists: commonArtists(profiles),
    origin: 'matching',
    pending_invites: [],
  }
}

/** Normalizează jsonb-ul întors de server la forma Team (câmpurile lipsă primesc valorile implicite). */
export function toTeam(raw: unknown): Team | null {
  if (raw == null) return null
  const t = raw as Partial<Team>
  return {
    id: String(t.id),
    name: String(t.name),
    color: String(t.color),
    queue_id: String(t.queue_id),
    age_group: t.age_group as Team['age_group'],
    score: Number(t.score ?? 0),
    icebreaker: t.icebreaker ?? null,
    members: (t.members ?? []).map((m) => ({ user_id: String(m.user_id), display_name: String(m.display_name) })),
    common_artists: (t.common_artists ?? []).map(String),
    origin: t.origin ?? 'matching',
    pending_invites: (t.pending_invites ?? []).map((m) => ({
      user_id: String(m.user_id),
      display_name: String(m.display_name),
    })),
  }
}

export const teamSupabase: TeamSupabaseApi = {
  async findTeam() {
    const { data, error } = await supabase().rpc('match_queue')
    if (error) throw toApiError(error)
    return toTeam(data)
  },

  async getMyTeam() {
    return fetchMyTeam()
  },

  async leaveTeam() {
    const { error } = await supabase().rpc('leave_team')
    if (error) throw toApiError(error)
  },

  async reportUser(_userId: string, _reason: string) {
    throw new ApiError('NOT_IMPLEMENTED', 'Raportarea nu e conectată la backend încă.')
  },

  onTeam(cb: (team: Team | null) => void): Unsubscribe {
    let active = true
    let previous = ''
    const tick = async () => {
      try {
        const team = await fetchMyTeam()
        if (!active) return
        const serialized = JSON.stringify(team)
        if (serialized !== previous) {
          previous = serialized
          cb(team)
        }
      } catch {
        // Polling continues; a future request can recover from a transient/session error.
      }
    }

    void tick()
    const timer = setInterval(tick, 4000)
    return () => {
      active = false
      clearInterval(timer)
    }
  },

  async getFriendCode() {
    return friendCode(await requireUid())
  },

  getFriends: teamMock.getFriends,
  addFriend: teamMock.addFriend,
  removeFriend: teamMock.removeFriend,
  createTeam: teamMock.createTeam,
  inviteToTeam: teamMock.inviteToTeam,
  getInvites: teamMock.getInvites,
  respondInvite: teamMock.respondInvite,
}
