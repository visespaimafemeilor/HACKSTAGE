// Mock pentru sondajul „Pe cine vrei să vezi diseară?”. Joacă rolul serverului (vote_tonight / tonight_crowd):
// aceleași reguli și aceeași formulă (crowd.ts). Boții sunt cei din lumea hărții (mock/world.ts, seed 42) și
// votează mereu, ca demo_crowd din seed. Votul tău stă în localStorage, pe profil și pe zi.

import { artists, festival, lineup, queues } from '../../data/festivals/nibiru'
import type { Api } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import { ApiError, TONIGHT_PICKS_MAX, type Profile, type TonightCrowd } from '../../types'
import { festivalDay } from '../battle/festivalDay'
import { generateWorld } from '../map/mock/world'
import userArtists from '../user/data/artists.json'
import { currentProfile } from '../user/api.mock.user'
import { botPicks, computeTonightCrowd, tonightDayIndex } from './crowd'

export type TonightApi = Pick<Api, 'getTonightCrowd' | 'voteTonight'>

const VOTES_KEY = 'qu.tonight.mock'
/** profil → { zi → artiști } */
type Stored = Record<string, Record<string, string[]>>

const { bots } = generateWorld(queues, userArtists as string[])
const artistNames = new Map(artists.map((a) => [a.id, a.name]))
const days = new Set(lineup.lineup.map((l) => l.day)).size

function me(): Profile {
  const p = currentProfile()
  if (!p) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return p
}

function tonightArtists(today: string): string[] {
  const day = tonightDayIndex(festival.starts_on, days, today)
  return lineup.lineup.filter((l) => l.day === day).map((l) => l.artist_id)
}

function crowdFor(profile: Profile, today: string): TonightCrowd | null {
  if (profile.festival_id !== festival.id) return null
  const concerts = lineup.lineup
    .filter((l) => l.day === tonightDayIndex(festival.starts_on, days, today))
    .map((l) => ({ artist_id: l.artist_id, artist_name: artistNames.get(l.artist_id) ?? l.artist_id }))
  const votes = new Map<string, string[]>()
  for (const b of bots) votes.set(b.id, botPicks(b, concerts, today))
  const mine = load<Stored>(VOTES_KEY, {})[profile.id]?.[today]
  if (mine?.length) votes.set(profile.id, mine)
  return computeTonightCrowd({
    lineup,
    artistNames,
    startsOn: festival.starts_on,
    today,
    votes,
    profiles: [...bots, profile],
    me: profile.id,
  })
}

export const tonightMock: TonightApi = {
  async getTonightCrowd() {
    await delay(200)
    return crowdFor(me(), festivalDay())
  },

  async voteTonight(artistIds) {
    await delay(250)
    const profile = me()
    if (profile.festival_id !== festival.id) throw new ApiError('BAD_INPUT', 'Festivalul tău nu are program azi.')
    const picks = [...new Set((artistIds ?? []).filter(Boolean))]
    if (picks.length < 1 || picks.length > TONIGHT_PICKS_MAX) throw new ApiError('BAD_INPUT', 'Alege între 1 și 3 artiști.')
    const today = festivalDay()
    const playing = new Set(tonightArtists(today))
    if (picks.some((a) => !playing.has(a))) throw new ApiError('BAD_INPUT', 'Poți vota doar artiști care cântă azi.')
    const all = load<Stored>(VOTES_KEY, {})
    // revotul înlocuiește votul de azi; zilele vechi nu mai contează, deci nu le păstrăm
    all[profile.id] = { [today]: picks }
    save(VOTES_KEY, all)
    return crowdFor(profile, today)!
  },
}
