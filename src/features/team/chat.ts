// Chatul de echipă: mesajele rapide și regulile, aceleași ca pe server
// (supabase/migrations/20261212235000_team_chat.sql). chat.test.ts verifică că listele sunt identice.

import type { AgeGroup } from '../../types'

export const CHAT_MAX = 300
/** cel mult atâtea mesaje în CHAT_RATE_WINDOW_MS */
export const CHAT_RATE = 8
export const CHAT_RATE_WINDOW_MS = 30_000
export const CHAT_KEEP_MS = 24 * 60 * 60 * 1000

/** Mesajele rapide: singurele permise la 14–15 ani (fără text liber, deci fără telefoane sau linkuri). */
export const CHAT_PRESETS = {
  where: 'Unde sunteți?',
  at_queue: 'Sunt la coadă, vin imediat',
  five_min: 'Ajung în 5 minute',
  wait: 'Așteptați-mă!',
  meet_stage: 'Ne vedem la scenă',
  meet_gate: 'Ne vedem la intrare',
  meet_food: 'Ne vedem la mâncare',
  battle: 'Facem un battle?',
  yes: 'Da!',
  no: 'Nu acum',
  fire: '🔥🔥🔥',
  lol: '😂',
  heart: '❤️',
  bye: 'Plec, ne vedem!',
} as const

export type ChatPreset = keyof typeof CHAT_PRESETS

export function isChatPreset(key: string): key is ChatPreset {
  return Object.prototype.hasOwnProperty.call(CHAT_PRESETS, key)
}

/** La 14–15 ani: doar mesaje rapide. */
export const canWriteFreeText = (age: AgeGroup) => age !== '14_15'

/** Spațiile multiple devin unul singur, fără spații la capete. */
export const tidyMessage = (text: string) => text.replace(/\s+/g, ' ').trim()

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(ro|com|net|org|me|io|gg|ly|app)\b)/i
const PHONE = /(\+?40|0)7[0-9]{8}/

/** Eroarea pe care ar da-o serverul pentru textul ăsta, sau null dacă e în regulă. */
export function chatTextError(text: string, age: AgeGroup): string | null {
  if (!canWriteFreeText(age)) return 'La 14–15 ani poți trimite doar mesaje rapide.'
  const clean = tidyMessage(text)
  if (clean.length < 1 || clean.length > CHAT_MAX) return `Mesajul trebuie să aibă între 1 și ${CHAT_MAX} de caractere.`
  if (age === '16_17' && (LINK.test(clean) || PHONE.test(clean.replace(/[\s.\-()]/g, '')))) {
    return 'Fără linkuri sau numere de telefon în chat.'
  }
  return null
}

const BAD_WORDS =
  /(?<![\p{L}\p{N}_])(pul[aăe][\p{L}\p{N}_]*|pizd[\p{L}\p{N}_]*|futu[\p{L}\p{N}_]*|fut|muie|muist[\p{L}\p{N}_]*|cur(ul)?|căcat[\p{L}\p{N}_]*|cacat[\p{L}\p{N}_]*|dracu[\p{L}\p{N}_]*|idiot[\p{L}\p{N}_]*|prost(ule|ul|o)?|bou(le)?|fuck[\p{L}\p{N}_]*|shit[\p{L}\p{N}_]*|bitch[\p{L}\p{N}_]*|cunt[\p{L}\p{N}_]*|dick[\p{L}\p{N}_]*|asshole[\p{L}\p{N}_]*)(?![\p{L}\p{N}_])/giu

/** Cuvintele urâte devin *** (ca team_chat_clean de pe server). */
export const cleanChatText = (text: string) => text.replace(BAD_WORDS, '***')
