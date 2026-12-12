import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CHAT_PRESETS, chatTextError, cleanChatText, tidyMessage } from './chat'

const sql = readFileSync(new URL('../../../supabase/migrations/20261212235000_team_chat.sql', import.meta.url), 'utf8')

describe('chat de echipă', () => {
  it('mesajele rapide sunt aceleași ca pe server', () => {
    const fromSql = Object.fromEntries(
      [...sql.matchAll(/when '([a-z_]+)'\s+then '([^']+)'/g)].map((m) => [m[1], m[2]]),
    )
    expect(fromSql).toEqual(CHAT_PRESETS)
  })

  it('14–15: doar mesaje rapide', () => {
    expect(chatTextError('salut', '14_15')).toMatch(/doar mesaje rapide/)
  })

  it('16–17: fără linkuri și telefoane', () => {
    expect(chatTextError('intra pe www.site.ro', '16_17')).toMatch(/linkuri/)
    expect(chatTextError('suna-ma 0722 123 456', '16_17')).toMatch(/telefon/)
    expect(chatTextError('ne vedem la scena', '16_17')).toBeNull()
    expect(chatTextError('vezi www.nibiru.ro', '18_plus')).toBeNull()
  })

  it('lungimea și spațiile', () => {
    expect(chatTextError('   ', '18_plus')).toMatch(/între 1 și 300/)
    expect(chatTextError('a'.repeat(301), '18_plus')).toMatch(/între 1 și 300/)
    expect(tidyMessage('  Salut,   unde  sunteți? ')).toBe('Salut, unde sunteți?')
  })

  it('cuvintele urâte devin ***', () => {
    expect(cleanChatText('esti un idiot')).toBe('esti un ***')
    expect(cleanChatText('Curcubeu la scenă')).toBe('Curcubeu la scenă')
  })
})
