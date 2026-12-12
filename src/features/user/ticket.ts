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

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Fallback pentru contexte non-secure (ex. http://192.168.x.x pe telefon), unde crypto.subtle lipsește.
function sha256(bytes: Uint8Array): Uint8Array {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ])
  const l = bytes.length * 8
  const n = ((bytes.length + 9 + 63) >> 6) << 6
  const buf = new Uint8Array(n)
  buf.set(bytes)
  buf[bytes.length] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(n - 4, l >>> 0, false)
  view.setUint32(n - 8, Math.floor(l / 2 ** 32), false)

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19
  const w = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))

  for (let i = 0; i < n; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false)
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3)
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10)
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7
    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0
  }
  const out = new Uint8Array(32)
  const ov = new DataView(out.buffer)
  ;[h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => ov.setUint32(i * 4, v, false))
  return out
}

function hmacSha256(keyBytes: Uint8Array, msg: Uint8Array): Uint8Array {
  const block = 64
  let k = keyBytes
  if (k.length > block) k = sha256(k)
  const ipad = new Uint8Array(block)
  const opad = new Uint8Array(block)
  ipad.set(k)
  opad.set(k)
  for (let i = 0; i < block; i++) { ipad[i] ^= 0x36; opad[i] ^= 0x5c }
  const inner = new Uint8Array(block + msg.length)
  inner.set(ipad)
  inner.set(msg, block)
  const innerHash = sha256(inner)
  const outer = new Uint8Array(block + innerHash.length)
  outer.set(opad)
  outer.set(innerHash, block)
  return sha256(outer)
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const msg = enc.encode(message)
  const keyBytes = enc.encode(secret)
  if (globalThis.crypto?.subtle) {
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const sig = await crypto.subtle.sign('HMAC', key, msg)
    return toHex(new Uint8Array(sig))
  }
  return toHex(hmacSha256(keyBytes, msg))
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
