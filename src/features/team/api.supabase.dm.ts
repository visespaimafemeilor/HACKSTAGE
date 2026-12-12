// Mesajele private între prieteni pe Supabase: RPC-urile din 20261212235200_direct_messages.sql.
// Live prin Postgres Changes pe direct_messages (filtrul to_user = eu), trecute prin RLS.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import type { TeamMessage } from '../../types'

export type DmApi = Pick<Api, 'getDirectMessages' | 'sendDirectMessage'>

export const dmSupabase: DmApi = {
  async getDirectMessages(friendId) {
    const { data, error } = await supabase().rpc('get_direct_messages', { p_friend: friendId })
    if (error) throw toApiError(error)
    return (data as TeamMessage[] | null) ?? []
  },

  async sendDirectMessage(friendId, input) {
    const { data, error } = await supabase().rpc('send_direct_message', {
      p_to: friendId,
      p_body: input.body ?? null,
      p_preset: input.preset ?? null,
    })
    if (error) throw toApiError(error)
    return data as TeamMessage
  },
}
