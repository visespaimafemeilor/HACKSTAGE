import { describe, expect, it, vi } from 'vitest'

vi.mock('virtual:pwa-register', () => ({ registerSW: () => async () => {} }))
const { isBusyPath } = await import('./pwaUpdate')

describe('actualizarea aplicației', () => {
  it('nu reîncarcă în battle sau în onboarding', () => {
    expect(isBusyPath('/battle')).toBe(true)
    expect(isBusyPath('/battle/abc')).toBe(true)
    expect(isBusyPath('/onboarding')).toBe(true)
  })

  it('reîncarcă pe celelalte ecrane', () => {
    expect(isBusyPath('/team')).toBe(false)
    expect(isBusyPath('/map')).toBe(false)
    expect(isBusyPath('/battleship')).toBe(false)
  })
})
