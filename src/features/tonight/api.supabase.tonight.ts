// Sondajul „Pe cine vrei să vezi diseară?” pe Supabase: RPC-urile vote_tonight și tonight_crowd din
// supabase/migrations/20261213000000_tonight_crowd.sql. Clientul nu vede niciun vot, doar agregatele.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import { ApiError, type CrowdLevel, type TonightConcert, type TonightCrowd } from '../../types'

export type TonightApi = Pick<Api, 'getTonightCrowd' | 'voteTonight'>

interface Row {
  day: string
  festival_day: number
  artist_id: string
  artist_name: string
  stage_id: string
  stage_name: string
  stage_x: number
  stage_y: number
  starts_at: string
  /** numeric vine ca string sau număr, după versiunea PostgREST */
  share: number | string
  estimated_people: number | null
  level: CrowdLevel
  arrive_early_min: number
  mine: boolean
  enough: boolean
}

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

export function rowsToCrowd(rows: Row[]): TonightCrowd | null {
  if (!rows.length) return null
  const concerts: TonightConcert[] = rows.map((r) => ({
    artist_id: r.artist_id,
    artist_name: r.artist_name,
    stage_id: r.stage_id,
    stage_name: r.stage_name,
    stage_x: r.stage_x,
    stage_y: r.stage_y,
    starts_at: r.starts_at,
    share: Number(r.share),
    estimated_people: r.estimated_people,
    level: r.level,
    arrive_early_min: r.arrive_early_min,
    mine: r.mine,
  }))
  return {
    day: rows[0].day,
    festival_day: rows[0].festival_day,
    enough: rows[0].enough,
    voted: concerts.some((c) => c.mine),
    concerts,
  }
}

async function load(): Promise<TonightCrowd | null> {
  const festival = await myFestival()
  const { data, error } = await supabase().rpc('tonight_crowd', { p_festival: festival })
  if (error) throw toApiError(error)
  return rowsToCrowd((data ?? []) as Row[])
}

export const tonightSupabase: TonightApi = {
  getTonightCrowd: load,

  async voteTonight(artistIds) {
    const { error } = await supabase().rpc('vote_tonight', { p_artists: artistIds })
    if (error) throw toApiError(error)
    const crowd = await load()
    if (!crowd) throw new ApiError('BAD_INPUT', 'Festivalul tău nu are program azi.')
    return crowd
  },
}
