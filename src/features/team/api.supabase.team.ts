// Echipa pe Supabase (BE-06): findTeam prin RPC-ul match_queue din
// supabase/migrations/20261212150000_match.sql. Aceleași tipuri și erori ca api.mock.team.ts
// (NOT_IN_QUEUE, ALREADY_IN_TEAM, FORBIDDEN pentru ghost, UNAUTHENTICATED).
// getMyTeam prin RPC-ul get_my_team (20261212170000_realtime.sql), getLeaderboard citește teams prin RLS.
// Restul funcțiilor de echipă rămân pe mock până au backend.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import type { LeaderboardEntry, Team } from '../../types'

export type TeamSupabaseApi = Pick<Api, 'findTeam' | 'getMyTeam' | 'getLeaderboard'>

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
    const { data, error } = await supabase().rpc('get_my_team')
    if (error) throw toApiError(error)
    return toTeam(data)
  },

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
