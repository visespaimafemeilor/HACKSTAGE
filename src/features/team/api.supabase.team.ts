// Echipa pe Supabase (BE-06): findTeam prin RPC-ul match_queue din
// supabase/migrations/20261212150000_match.sql. Aceleași tipuri și erori ca api.mock.team.ts
// (NOT_IN_QUEUE, ALREADY_IN_TEAM, FORBIDDEN pentru ghost, UNAUTHENTICATED).
// Restul funcțiilor de echipă rămân pe mock până au backend.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import type { Team } from '../../types'

export type TeamSupabaseApi = Pick<Api, 'findTeam'>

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
}
