// Echipa pe Supabase (BE-06): findTeam prin RPC-ul match_queue din
// supabase/migrations/20261212150000_match.sql. Aceleași tipuri și erori ca api.mock.team.ts
// (NOT_IN_QUEUE, ALREADY_IN_TEAM, FORBIDDEN pentru ghost, UNAUTHENTICATED).
// getMyTeam prin RPC-ul get_my_team (20261212180000_realtime.sql), getLeaderboard citește teams prin RLS.
// Restul funcțiilor de echipă rămân pe mock până au backend.
import { supabase } from '../../lib/supabase'
import { toApiError } from '../../services/supabase-errors'
import type { Api, Unsubscribe } from '../../services/api'
import { ApiError, type LeaderboardEntry, type Team } from '../../types'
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
  | 'getLeaderboard'
>

async function requireUid(): Promise<string> {
  const { data } = await supabase().auth.getSession()
  const uid = data.session?.user.id
  if (!uid) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return uid
}

async function fetchMyTeam(): Promise<Team | null> {
  const { data, error } = await supabase().rpc('get_my_team')
  if (error) throw toApiError(error)
  return toTeam(data)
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

  // RLS „teams same group”: doar echipele din festivalul și grupa ta
  async getLeaderboard() {
    const { data, error } = await supabase()
      .from('teams')
      .select('id, name, color, score')
      .order('score', { ascending: false })
      .order('name')
      .limit(50)
    if (error) throw toApiError(error)
    return (data ?? []).map(
      (t): LeaderboardEntry => ({ team_id: t.id as string, name: t.name as string, color: t.color as string, score: Number(t.score) }),
    )
  },
}
