// Clientul Supabase. Îl importă DOAR implementările api.supabase.*; UI-ul trece prin `api`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

/**
 * Cu cât e ceasul serverului înaintea telefonului (ms), din header-ul Date al răspunsurilor.
 * Countdown-ul din battle îl folosește ca toți jucătorii să vadă aceeași secundă.
 * Date are rezoluție de 1 s, deci ignorăm diferențele mai mici de 1,5 s (ar fi doar zgomot).
 */
let clockOffset = 0
export const serverClockOffset = () => clockOffset

const timedFetch: typeof fetch = async (input, init) => {
  const sent = Date.now()
  const res = await fetch(input, init)
  const date = res.headers.get('date')
  if (date) {
    const offset = new Date(date).getTime() + 500 - (sent + Date.now()) / 2
    clockOffset = Math.abs(offset) > 1500 ? offset : 0
  }
  return res
}

export function supabase(): SupabaseClient {
  if (client) return client
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY lipsesc din .env (sau pune VITE_USE_MOCKS=true).')
  }
  client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: timedFetch } })
  return client
}
