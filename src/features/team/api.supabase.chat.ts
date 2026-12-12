// Chatul de echipă pe Supabase: RPC-urile din 20261212235000_team_chat.sql. Live prin Postgres Changes pe
// team_messages (vezi useTeamChat), trecute prin RLS-ul „team messages of my team”.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import type { TeamMessage } from '../../types'

export type ChatSupabaseApi = Pick<Api, 'getTeamMessages' | 'sendTeamMessage'>

export const chatSupabase: ChatSupabaseApi = {
  async getTeamMessages() {
    const { data, error } = await supabase().rpc('get_team_messages')
    if (error) throw toApiError(error)
    return (data as TeamMessage[] | null) ?? []
  },

  async sendTeamMessage(input) {
    const { data, error } = await supabase().rpc('send_team_message', {
      p_body: input.body ?? null,
      p_preset: input.preset ?? null,
    })
    if (error) throw toApiError(error)
    return data as TeamMessage
  },
}
