// Implementarea reală a contractului `Api`. Ca api.mock.ts: doar adună bucățile din fiecare feature.
// Funcțiile neacoperite de Supabase rămân pe mock.
import { battleSupabase } from '../features/battle/api.supabase.battle'
import { mapSupabase } from '../features/map/api.supabase.map'
import { teamSupabase } from '../features/team/api.supabase.team'
import { userSupabase } from '../features/user/api.supabase.user'
import { chatSupabase } from '../features/team/api.supabase.chat'
import { friendsSupabase } from '../features/team/api.supabase.friends'
import { dmSupabase } from '../features/team/api.supabase.dm'
import { tonightSupabase } from '../features/tonight/api.supabase.tonight'
import type { Api } from './api'
import { mockApi } from './api.mock'

export const supabaseApi: Api = {
  ...mockApi,
  ...userSupabase,
  ...mapSupabase,
  ...teamSupabase,
  ...chatSupabase,
  ...friendsSupabase,
  ...dmSupabase,
  ...battleSupabase,
  ...tonightSupabase,
}
