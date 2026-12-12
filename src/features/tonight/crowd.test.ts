import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Lineup } from '../../data/schemas'
import { lineup } from '../../data/festivals/nibiru'
import {
  ARRIVE_EARLY_MIN, MIN_RESPONSES, PRIOR_WEIGHT,
  adviceText, arriveBy, botPicks, computeTonightCrowd, concertSummary, crowdLevel, estimatePeople,
  peopleText, percentText, smoothedShare, tonightDayIndex,
} from './crowd'

const small: Lineup = {
  stages: [
    { id: 'mare', name: 'Scena mare', capacity: 15000, pos: [10, 20] },
    { id: 'mica', name: 'Scena mică', capacity: 2000, pos: [30, 40] },
  ],
  expected_attendance: [{ day: 1, people: 30000 }, { day: 2, people: 20000 }],
  lineup: [
    { day: 1, artist_id: 'ian', stage_id: 'mare', starts_at: '22:30' },
    { day: 1, artist_id: 'puya', stage_id: 'mica', starts_at: '20:00' },
    { day: 2, artist_id: 'inna', stage_id: 'mare', starts_at: '21:00' },
  ],
}
const names = new Map([['ian', 'Ian'], ['puya', 'Puya'], ['inna', 'Inna']])

function votes(n: number, picks: string[], prefix = 'u'): Map<string, string[]> {
  return new Map(Array.from({ length: n }, (_, i) => [`${prefix}${i}`, picks]))
}

describe('tonightDayIndex', () => {
  it('în timpul festivalului e chiar ziua lui', () => {
    expect(tonightDayIndex('2027-08-05', 4, '2027-08-05')).toBe(1)
    expect(tonightDayIndex('2027-08-05', 4, '2027-08-08')).toBe(4)
  })
  it('înainte și după, programul se reia ciclic', () => {
    expect(tonightDayIndex('2027-08-05', 4, '2027-08-09')).toBe(1)
    expect(tonightDayIndex('2027-08-05', 4, '2027-08-04')).toBe(4)
    expect(tonightDayIndex('2027-08-05', 4, '2026-12-12')).toBeGreaterThanOrEqual(1)
  })
})

describe('formula', () => {
  it('netezește cu popularitatea, cu greutatea de 30 de voturi', () => {
    expect(PRIOR_WEIGHT).toBe(30)
    // fără răspunsuri: doar popularitatea (fani / profiluri)
    expect(smoothedShare(0, 0, 25, 100)).toBeCloseTo(0.25)
    // 30 de răspunsuri, toate pentru el, popularitate 0 → jumătate
    expect(smoothedShare(30, 30, 0, 100)).toBeCloseTo(0.5)
    expect(smoothedShare(500, 100, 100, 100)).toBe(1)
  })

  it('aceleași praguri ca la cozi și minutele 0 / 10 / 25 / 45', () => {
    expect(crowdLevel(3400, 10000)).toBe('low')
    expect(crowdLevel(3500, 10000)).toBe('medium')
    expect(crowdLevel(6500, 10000)).toBe('high')
    expect(crowdLevel(9000, 10000)).toBe('packed')
    expect(ARRIVE_EARLY_MIN).toEqual({ low: 0, medium: 10, high: 25, packed: 45 })
  })

  it('rotunjește oamenii la sute și scade minutele din oră', () => {
    expect(estimatePeople(0.38, 30000)).toBe(11400)
    expect(arriveBy('22:30', 45)).toBe('21:45')
    expect(arriveBy('00:10', 25)).toBe('23:45')
  })
})

describe('computeTonightCrowd', () => {
  const base = { lineup: small, artistNames: names, startsOn: '2027-08-05', today: '2027-08-05', profiles: [], me: 'eu' }

  it('arată doar concertele de azi, după oră', () => {
    const r = computeTonightCrowd({ ...base, votes: new Map() })!
    expect(r.festival_day).toBe(1)
    expect(r.concerts.map((c) => c.artist_id)).toEqual(['puya', 'ian'])
  })

  it('sub 20 de răspunsuri: fără cifre absolute', () => {
    const r = computeTonightCrowd({ ...base, votes: votes(MIN_RESPONSES - 1, ['ian']) })!
    expect(r.enough).toBe(false)
    expect(r.concerts.every((c) => c.estimated_people === null)).toBe(true)
    expect(r.concerts.find((c) => c.artist_id === 'ian')!.share).toBeGreaterThan(0)
  })

  it('de la 20 de răspunsuri: oameni estimați, nivel față de scenă și ora de sosire', () => {
    const v = votes(30, ['ian'])
    v.set('eu', ['ian', 'puya'])
    const r = computeTonightCrowd({ ...base, votes: v })!
    const ian = r.concerts.find((c) => c.artist_id === 'ian')!
    expect(r.enough).toBe(true)
    expect(r.voted).toBe(true)
    expect(ian.mine).toBe(true)
    // (31 + 0) / (31 + 30) × 30.000 ≈ 15.200 > 90% din 15.000
    expect(ian.estimated_people).toBe(15200)
    expect(ian.level).toBe('packed')
    expect(ian.arrive_early_min).toBe(45)
    expect(concertSummary(ian)).toBe('~15.200 de oameni (51% din festival). Va fi plin: ajunge pe la 21:45.')
  })

  it('fără program în festival → null', () => {
    expect(computeTonightCrowd({ ...base, lineup: { ...small, lineup: [] }, votes: new Map() })).toBeNull()
  })
})

describe('boții', () => {
  const concerts = [...names].map(([artist_id, artist_name]) => ({ artist_id, artist_name }))
  it('aleg 1–3 artiști, întâi pe cei preferați, determinist pe zi', () => {
    for (let i = 0; i < 20; i++) {
      const bot = { id: `bot-${i}`, artists: ['Puya'] }
      const a = botPicks(bot, concerts, '2027-08-05')
      expect(a.length).toBeGreaterThanOrEqual(1)
      expect(a.length).toBeLessThanOrEqual(3)
      expect(a[0]).toBe('puya')
      expect(new Set(a).size).toBe(a.length)
      expect(botPicks(bot, concerts, '2027-08-05')).toEqual(a)
    }
  })
  it('fără niciun artist preferat aleg tot 1–3', () => {
    const a = botPicks({ id: 'bot-02', artists: ['Altcineva'] }, concerts, '2027-08-05')
    expect(a.length).toBeGreaterThanOrEqual(1)
  })
})

describe('texte', () => {
  it('sub 100 și sfaturi fără oră', () => {
    expect(peopleText(40)).toBe('sub 100 de oameni')
    expect(percentText(0.001)).toBe('sub 1%')
    expect(percentText(0.384)).toBe('38%')
    expect(adviceText({ level: 'low', arrive_early_min: 0, starts_at: '20:00' })).toBe('Va fi loc: poți veni la fix.')
  })
})

describe('seed', () => {
  it('supabase/seeds/lineup.sql e generat din lineup.json (npm run seed:lineup)', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/seeds/lineup.sql'), 'utf8')
    for (const l of lineup.lineup) expect(sql).toContain(`'nibiru', ${l.day}, '${l.artist_id}'`)
    for (const s of lineup.stages) expect(sql).toContain(`'${s.id}', 'nibiru', '${s.name.replace(/'/g, "''")}', ${s.capacity}`)
  })
})
