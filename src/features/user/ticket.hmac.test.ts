import { afterEach, describe, expect, it, vi } from 'vitest'
import { hmacHex } from './ticket'

// RFC 4231, test case 2
const RFC = ['Jefe', 'what do ya want for nothing?', '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'] as const

const cases: [string, string][] = [
  ['queueup-dev-secret', 'eyJmIjoibmliaXJ1IiwiYmQiOiIyMDA0LTAxLTExIiwidGlkIjoiTkItRUNIMSJ9'],
  ['k', ''],
  ['x'.repeat(100), 'mesaj mai lung decât un bloc '.repeat(10)], // cheie > 64 octeți
]

describe('hmacHex', () => {
  afterEach(() => vi.restoreAllMocks())

  it('respectă vectorul RFC 4231', async () => {
    expect(await hmacHex(RFC[0], RFC[1])).toBe(RFC[2])
  })

  it('fără crypto.subtle (Safari pe http) dă aceleași semnături', async () => {
    const expected = await Promise.all(cases.map(([k, m]) => hmacHex(k, m)))
    vi.spyOn(globalThis, 'crypto', 'get').mockReturnValue({} as Crypto)
    expect(await hmacHex(RFC[0], RFC[1])).toBe(RFC[2])
    for (const [i, [k, m]] of cases.entries()) expect(await hmacHex(k, m)).toBe(expected[i])
  })
})
