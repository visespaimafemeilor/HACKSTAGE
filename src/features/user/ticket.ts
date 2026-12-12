// Formatul biletului: QU1.<payload base64url>.<HMAC-SHA256 hex>
// payload decodat: {"f": "beach-please", "bd": "2010-03-14", "tid": "BP-0042"}
// Clientul poate DOAR să citească payload-ul (preview). Semnătura și grupa le verifică serverul.

import type { AgeGroup, FestivalId } from '../../types'

export interface TicketPayload {
  f: FestivalId
  bd: string
  tid: string
}

export interface ParsedTicket {
  raw: string
  payloadB64: string
  signature: string
  payload: TicketPayload
}

const PREFIX = 'QU1'

function b64urlDecode(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  const bin = atob(b64)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/** Returnează null dacă biletul nu are forma corectă. NU verifică semnătura. */
export function parseTicket(raw: string): ParsedTicket | null {
  const parts = raw.trim().split('.')
  if (parts.length !== 3 || parts[0] !== PREFIX) return null
  const [, payloadB64, signature] = parts
  if (!/^[0-9a-f]{64}$/i.test(signature)) return null
  try {
    const p = JSON.parse(b64urlDecode(payloadB64))
    if (typeof p?.f !== 'string' || typeof p?.bd !== 'string' || typeof p?.tid !== 'string') return null
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.bd)) return null
    return { raw: raw.trim(), payloadB64, signature: signature.toLowerCase(), payload: p }
  } catch {
    return null
  }
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Vârsta în ani împliniți la data `on` (ambele YYYY-MM-DD). Echivalent cu age() din Postgres. */
export function ageOn(birthDate: string, on: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number)
  const [oy, om, od] = on.split('-').map(Number)
  let age = oy - by
  if (om < bm || (om === bm && od < bd)) age--
  return age
}

/** Oglinda funcției SQL compute_age_group(bd, starts_on). null = sub 14 ani. */
export function computeAgeGroup(birthDate: string, festivalStartsOn: string): AgeGroup | null {
  const age = ageOn(birthDate, festivalStartsOn)
  if (age < 14) return null
  if (age <= 15) return '14_15'
  if (age <= 17) return '16_17'
  return '18_plus'
}

export const AGE_GROUP_LABEL: Record<AgeGroup, string> = {
  '14_15': '14–15 ani',
  '16_17': '16–17 ani',
  '18_plus': '18+',
}
