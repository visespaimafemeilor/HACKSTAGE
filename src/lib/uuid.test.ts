import { afterEach, describe, expect, it, vi } from 'vitest'
import { uuid } from './uuid'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('uuid', () => {
  afterEach(() => vi.restoreAllMocks())

  it('folosește crypto.randomUUID când există', () => {
    expect(uuid()).toMatch(V4)
  })

  it('merge și fără randomUUID (Safari pe http)', () => {
    const real = globalThis.crypto
    vi.spyOn(globalThis, 'crypto', 'get').mockReturnValue({
      getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a),
    } as unknown as Crypto)
    const ids = new Set(Array.from({ length: 50 }, () => uuid()))
    expect(ids.size).toBe(50)
    for (const id of ids) expect(id).toMatch(V4)
  })
})
