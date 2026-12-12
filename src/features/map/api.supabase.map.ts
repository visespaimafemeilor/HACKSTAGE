// Harta pe Supabase (BE-05): aceleași 3 funcții și aceleași erori ca api.mock.map.ts,
// prin RPC-urile din supabase/migrations/20261212140000_map.sql.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import { avatarUrls } from '../user/api.supabase.user'
import { ApiError, type MemberPosition, type PlayerMarker, type QueueDensity, type TeamMarker } from '../../types'

export type MapApi = Pick<Api, 'joinQueue' | 'getQueueDensity' | 'getTeamMarkers' | 'getPlayerMarkers' | 'getTeammatePositions'>

/** Festivalul profilului curent (contractul nu-l primește ca parametru). Cache per utilizator. */
let cached: { uid: string; festival: string } | null = null

async function myFestival(): Promise<string> {
  const sb = supabase()
  const { data: auth } = await sb.auth.getSession()
  const uid = auth.session?.user.id
  if (!uid) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  if (cached?.uid === uid) return cached.festival
  const { data, error } = await sb.from('profiles').select('festival_id').eq('id', uid).maybeSingle()
  if (error) throw toApiError(error)
  if (!data) throw new ApiError('UNAUTHENTICATED', 'Nu ai profil. Scanează biletul.')
  cached = { uid, festival: data.festival_id as string }
  return cached.festival
}

export const mapSupabase: MapApi = {
  async joinQueue(queueId, x, y) {
    const { error } = await supabase().rpc('join_queue', { p_queue: queueId, p_x: x, p_y: y })
    if (error) throw toApiError(error)
    return { ok: true }
  },

  async getQueueDensity() {
    const festival = await myFestival()
    const { data, error } = await supabase().rpc('queue_density', { p_festival: festival })
    if (error) throw toApiError(error)
    return ((data ?? []) as QueueDensity[]).map((d) => ({ queue_id: d.queue_id, count: d.count }))
  },

  async getTeamMarkers() {
    const festival = await myFestival()
    const { data, error } = await supabase().rpc('team_markers', { p_festival: festival })
    if (error) throw toApiError(error)
    return ((data ?? []) as TeamMarker[]).map((m) => ({
      team_id: m.team_id,
      name: m.name,
      color: m.color,
      x: m.x,
      y: m.y,
      size: m.size,
    }))
  },

  // jucătorii solo: la anchor-ul cozii, cu numele și poza lor (vezi player_markers în 20261212200500_avatars.sql)
  async getPlayerMarkers() {
    const festival = await myFestival()
    const { data, error } = await supabase().rpc('player_markers', { p_festival: festival })
    if (error) throw toApiError(error)
    type Row = Omit<PlayerMarker, 'avatar_url'> & { avatar_path: string | null }
    const rows = (data ?? []) as Row[]
    const urls = await avatarUrls(rows.map((p) => p.avatar_path))
    return rows.map((p) => ({
      user_id: p.user_id,
      name: p.name,
      avatar_url: (p.avatar_path && urls.get(p.avatar_path)) || null,
      queue_id: p.queue_id,
      x: p.x,
      y: p.y,
      common: p.common,
    }))
  },

  async getTeammatePositions() {
    const { data, error } = await supabase().rpc('teammate_positions')
    if (error) throw toApiError(error)
    return ((data ?? []) as MemberPosition[]).map((m) => ({
      user_id: m.user_id,
      display_name: m.display_name,
      queue_id: m.queue_id,
      x: m.x,
      y: m.y,
      is_me: m.is_me,
    }))
  },
}
