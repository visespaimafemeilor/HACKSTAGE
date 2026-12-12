// Răspunsuri „despre tine” pentru boții din mock. Deterministe după id (alt PRNG decât cel al lumii,
// ca boții, cozile și echipele generate să rămână exact aceleași ca înainte).

import { ABOUT_LIMITS, ABOUT_LISTS, ABOUT_SINGLES, type AboutListField, type AboutSingleField } from '../features/user/aboutMe'
import { hashString, mulberry32 } from '../lib/rng'
import type { ProfileAbout } from '../types'

export function mockAbout(id: string): ProfileAbout {
  const rand = mulberry32(hashString('about:' + id))
  const pickSome = (field: AboutListField): string[] => {
    const ids = ABOUT_LISTS[field].map((c) => c.id)
    const { min, max } = ABOUT_LIMITS[field]
    const n = Math.min(ids.length, min + Math.floor(rand() * (max - min + 1)))
    const out = new Set<string>()
    while (out.size < n) out.add(ids[Math.floor(rand() * ids.length)])
    return [...out]
  }
  const pickOne = (field: AboutSingleField): string => {
    const ids = ABOUT_SINGLES[field].map((c) => c.id)
    return ids[Math.floor(rand() * ids.length)]
  }
  // aproape toți vorbesc română; câțiva doar engleză sau maghiară, ca regula de limbă să conteze
  const langRoll = rand()
  const languages = langRoll < 0.85 ? ['ro', ...(rand() < 0.6 ? ['en'] : [])] : langRoll < 0.93 ? ['en'] : ['hu', 'ro']
  return {
    genres: pickSome('genres'),
    interests: pickSome('interests'),
    languages,
    looking_for: pickSome('looking_for'),
    festival_vibe: pickOne('festival_vibe'),
    social_style: pickOne('social_style'),
    play_style: pickOne('play_style'),
  }
}
