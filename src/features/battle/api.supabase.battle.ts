// Citirile de battle pe Supabase (RT-06): ce re-citesc hook-urile realtime la fiecare eveniment.
// Prin RLS „my battles”: doar battle-urile echipei tale. Logica (challenge, respond, submit-answer,
// battle-next) e în RT-04 / RT-05 și rămâne pe mock până atunci.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import { ApiError, type Battle } from '../../types'

export type BattleSupabaseApi = Pick<Api, 'getBattle' | 'getIncomingChallenges'>

/** exact câmpurile din contractul Battle (fără festival_id, age_group, created_at) */
const BATTLE_COLS = 'id, team_a, team_b, status, current_q, total_q, q_ends_at, score_a, score_b, winner, last_reveal'

export const battleSupabase: BattleSupabaseApi = {
  async getBattle(battleId) {
    const { data, error } = await supabase().from('battles').select(BATTLE_COLS).eq('id', battleId).maybeSingle()
    if (error) throw toApiError(error)
    if (!data) throw new ApiError('FORBIDDEN', 'Battle-ul nu există sau nu e al echipei tale.')
    return data as Battle
  },

  async getIncomingChallenges() {
    const sb = supabase()
    const { data: team, error: teamError } = await sb.rpc('my_team')
    if (teamError) throw toApiError(teamError)
    if (!team) return []
    const { data, error } = await sb
      .from('battles')
      .select(BATTLE_COLS)
      .eq('team_b', team as string)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
    if (error) throw toApiError(error)
    return (data ?? []) as Battle[]
  },
}
