import { describe, expect, it } from 'vitest'
import type { TeamMessage } from '../../types'
import { countTeamUnread } from './unread'

const msg = (id: string, user_id: string, at: string, is_me = false): TeamMessage => ({
  id, user_id, display_name: user_id, body: 'x', preset: null, created_at: at, is_me,
})

describe('countTeamUnread', () => {
  const list = [
    msg('1', 'ana', '2026-12-12T20:00:00Z'),
    msg('2', 'me', '2026-12-12T20:01:00Z', true),
    msg('3', 'bia', '2026-12-12T20:02:00Z'),
    msg('4', 'ana', '2026-12-12T20:03:00Z'),
  ]
  it('numără doar mesajele colegilor de după ultima vizită', () => {
    expect(countTeamUnread(list, '2026-12-12T20:01:00Z', [])).toBe(2)
  })
  it('fără vizită anterioară, toate ale colegilor sunt noi', () => {
    expect(countTeamUnread(list, '', [])).toBe(3)
  })
  it('colegii raportați nu se numără', () => {
    expect(countTeamUnread(list, '', ['ana'])).toBe(1)
  })
  it('mesajele mele nu sunt niciodată necitite', () => {
    expect(countTeamUnread([msg('2', 'me', '2026-12-12T20:01:00Z', true)], '', [])).toBe(0)
  })
})
