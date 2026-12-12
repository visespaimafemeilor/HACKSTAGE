// Implementarea reală a contractului `Api`. Ca api.mock.ts: doar adună bucățile din fiecare feature.
// Ce nu are încă backend (restul echipei, battle) rămâne pe mock până își face fiecare partea.
import { battleSupabase } from '../features/battle/api.supabase.battle'
import { mapSupabase } from '../features/map/api.supabase.map'
import { teamSupabase } from '../features/team/api.supabase.team'
import { userSupabase } from '../features/user/api.supabase.user'
import type { Api } from './api'
import { mockApi } from './api.mock'

export const supabaseApi: Api = {
  ...mockApi,
  ...userSupabase,
  ...mapSupabase,
  ...teamSupabase,
  ...battleSupabase,
}
