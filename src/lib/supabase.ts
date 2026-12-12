// Clientul Supabase. Îl importă DOAR implementările api.supabase.*; UI-ul trece prin `api`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

export function supabase(): SupabaseClient {
  if (client) return client
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY lipsesc din .env (sau pune VITE_USE_MOCKS=true).')
  }
  client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  return client
}
