// Întrebările „despre tine”: listele din aplicație și cele din baza de date trebuie să fie aceleași,
// iar scorul de potrivire să se comporte cum promite (ordinea veche când nu există răspunsuri).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ABOUT_LIMITS,
  ABOUT_LISTS,
  ABOUT_SINGLES,
  EMPTY_ABOUT,
  MATCH_WEIGHTS,
  cleanAbout,
  isAboutComplete,
  jaccard,
  matchScore,
} from './aboutMe'

const sql = readFileSync(new URL('../../../supabase/migrations/20261212233000_profile_about.sql', import.meta.url), 'utf8')

/** Corpul unei funcții SQL `case p_field when '<x>' then <valoare>`. */
function sqlCase(fn: string): Map<string, string> {
  const body = sql.slice(sql.indexOf(`function public.${fn}(`))
  const end = body.indexOf('$$;')
  const out = new Map<string, string>()
  for (const m of body.slice(0, end).matchAll(/when '([a-z_]+)' then (array\[[^\]]*\]|\d+)/g)) out.set(m[1], m[2])
  return out
}

describe('listele din aboutMe.ts = about_choices() / about_max() din migrație', () => {
  const choices = sqlCase('about_choices')
  const maxes = sqlCase('about_max')
  const all = { ...ABOUT_LISTS, ...ABOUT_SINGLES }

  it('aceleași câmpuri', () => {
    expect([...choices.keys()].sort()).toEqual(Object.keys(all).sort())
  })

  for (const [field, list] of Object.entries(all)) {
    it(`aceleași valori, în aceeași ordine: ${field}`, () => {
      const ids = [...(choices.get(field) ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1])
      expect(ids).toEqual(list.map((c) => c.id))
    })
  }

  for (const [field, { max }] of Object.entries(ABOUT_LIMITS)) {
    it(`același maxim: ${field}`, () => {
      expect(Number(maxes.get(field))).toBe(max)
    })
  }

  it('aceleași ponderi ca match_score()', () => {
    const body = sql.slice(sql.indexOf('function public.match_score('))
    const weights = [...body.slice(0, body.indexOf('$$;', body.indexOf('$$') + 2)).matchAll(/(0\.\d+) \*/g)].map((m) =>
      Number(m[1]),
    )
    expect(weights).toEqual(Object.values(MATCH_WEIGHTS))
  })
})

describe('cleanAbout', () => {
  it('scoate duplicatele și păstrează ordinea', () => {
    expect(cleanAbout({ genres: ['trap', 'pop', 'trap'] })).toMatchObject({ genres: ['trap', 'pop'] })
  })
  it('refuză valori necunoscute', () => {
    expect(typeof cleanAbout({ interests: ['gaming', 'betting'] })).toBe('string')
    expect(typeof cleanAbout({ play_style: 'tryhard' })).toBe('string')
  })
  it('refuză peste maxim', () => {
    expect(typeof cleanAbout({ looking_for: ['friends', 'squad', 'concerts', 'battles'] })).toBe('string')
  })
  it('lipsă = gol', () => {
    expect(cleanAbout({})).toEqual(EMPTY_ABOUT)
  })
})

describe('isAboutComplete', () => {
  it('cere minimul pe fiecare listă', () => {
    expect(isAboutComplete({})).toBe(false)
    expect(isAboutComplete({ genres: ['pop'], interests: ['gaming'], languages: ['ro'], looking_for: ['friends'] })).toBe(true)
  })
})

describe('matchScore', () => {
  const base = { artists: ['Ian', 'Nane', 'Azteca'] }

  it('ponderile fac 1', () => {
    expect(Object.values(MATCH_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
  })

  it('doi oameni identici, cu toate răspunsurile = 1', () => {
    const p = {
      ...base,
      genres: ['trap'],
      interests: ['gaming'],
      languages: ['ro'],
      looking_for: ['friends'],
      festival_vibe: 'dance',
      social_style: 'depends',
      play_style: 'casual',
    }
    expect(matchScore(p, p)).toBeCloseTo(1)
  })

  it('fără răspunsuri, ordinea e cea după artiști (ca înainte)', () => {
    const me = { artists: ['Ian', 'Nane', 'Azteca', 'Oscar'] }
    const a = { artists: ['Ian', 'Nane', 'Azteca'] }
    const b = { artists: ['Ian', 'Travis Scott'] }
    expect(jaccard(a.artists, me.artists)).toBeGreaterThan(jaccard(b.artists, me.artists))
    expect(matchScore(a, me)).toBeGreaterThan(matchScore(b, me))
  })

  it('interesele comune urcă scorul la artiști egali', () => {
    const me = { ...base, interests: ['gaming', 'anime'] }
    expect(matchScore({ ...base, interests: ['gaming', 'anime'] }, me)).toBeGreaterThan(
      matchScore({ ...base, interests: ['books'] }, me),
    )
  })

  it('fără limbă comună scade, limbă lipsă e neutră', () => {
    const me = { ...base, languages: ['ro'] }
    const common = matchScore({ ...base, languages: ['ro', 'en'] }, me)
    const unknown = matchScore({ ...base, languages: [] }, me)
    const none = matchScore({ ...base, languages: ['hu'] }, me)
    expect(common).toBeGreaterThan(unknown)
    expect(unknown).toBeGreaterThan(none)
  })

  it('stilul social: vecinii sunt mai aproape decât extremele', () => {
    const me = { ...base, social_style: 'small-group' }
    expect(matchScore({ ...base, social_style: 'depends' }, me)).toBeGreaterThan(
      matchScore({ ...base, social_style: 'big-group' }, me),
    )
  })
})
