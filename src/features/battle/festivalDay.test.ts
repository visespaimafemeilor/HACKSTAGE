import { describe, expect, it } from 'vitest'
import { dayLabel, festivalDay, shiftDay } from './festivalDay'

describe('festivalDay', () => {
  it('folosește ora României, nu UTC', () => {
    // 22:30 UTC pe 12 aug = 01:30 pe 13 aug la București (vara, UTC+3)
    expect(festivalDay(new Date('2027-08-12T22:30:00Z'))).toBe('2027-08-13')
    expect(festivalDay(new Date('2027-08-12T20:59:00Z'))).toBe('2027-08-12')
    // iarna, UTC+2
    expect(festivalDay(new Date('2026-12-12T22:30:00Z'))).toBe('2026-12-13')
  })

  it('mută ziua peste lună, an și schimbarea orei', () => {
    expect(shiftDay('2027-08-01', -1)).toBe('2027-07-31')
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2027-03-28', 1)).toBe('2027-03-29')
  })

  it('scrie Azi / Ieri, altfel ziua săptămânii', () => {
    expect(dayLabel('2027-08-13', '2027-08-13')).toBe('Azi')
    expect(dayLabel('2027-08-12', '2027-08-13')).toBe('Ieri')
    expect(dayLabel('2027-08-10', '2027-08-13')).toBe('marți, 10 august')
  })
})
