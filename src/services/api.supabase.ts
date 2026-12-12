// Implementarea reală a contractului `Api`. Ca api.mock.ts: doar adună bucățile din fiecare feature.
// Ce nu are încă backend (echipă, prieteni) rămâne pe mock până își face fiecare partea.
import { battleSupabase } from '../features/battle/api.supabase.battle'
import { mapSupabase } from '../features/map/api.supabase.map'
import { userSupabase } from '../features/user/api.supabase.user'
import type { Api } from './api'
import { mockApi } from './api.mock'

export const supabaseApi: Api = {
  ...mockApi,
  ...userSupabase,
  ...mapSupabase,
  ...battleSupabase,
}
