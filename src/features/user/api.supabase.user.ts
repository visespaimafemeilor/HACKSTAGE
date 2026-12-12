// Sesiunea pe Supabase, minimă: utilizator anonim + profil prin Edge Function claim-ticket.
// Adăugat pentru ca harta să meargă cu VITE_USE_MOCKS=false. BE-08 (user) îl poate înlocui.
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { toApiError } from '../../services/supabase-errors'
import type { Profile } from '../../types'
import type { UserApi } from './api.mock.user'

const PROFILE_COLS = 'id, display_name, age_group, festival_id, artists, is_ghost'

async function ensureUser(): Promise<string> {
  const sb = supabase()
  const { data } = await sb.auth.getSession()
  if (data.session) return data.session.user.id
  const { data: signed, error } = await sb.auth.signInAnonymously()
  if (error || !signed.user) throw toApiError(error ?? { message: 'UNAUTHENTICATED' })
  return signed.user.id
}

export const userSupabase: UserApi = {
  async getSession() {
    const uid = await ensureUser()
    const { data, error } = await supabase().from('profiles').select(PROFILE_COLS).eq('id', uid).maybeSingle()
    if (error) throw toApiError(error)
    return (data as Profile | null) ?? null
  },

  async claimTicket(req) {
    await ensureUser()
    const { data, error } = await supabase().functions.invoke('claim-ticket', { body: req })
    if (error) {
      if (error instanceof FunctionsHttpError) {
        const body = (await error.context.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
        throw toApiError({ message: body?.error?.code, details: body?.error?.message })
      }
      throw toApiError(error)
    }
    return data as Profile
  },

  async updateProfile(patch) {
    const uid = await ensureUser()
    const { data, error } = await supabase().from('profiles').update(patch).eq('id', uid).select(PROFILE_COLS).single()
    if (error) throw toApiError(error)
    return data as Profile
  },

  async signOut() {
    await supabase().auth.signOut()
  },
}
