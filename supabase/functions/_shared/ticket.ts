// Formatul biletului: QU1.<payload base64url>.<HMAC-SHA256(payload base64url, TICKET_SECRET) hex>
// Aceeași logică ca src/features/user/ticket.ts (clientul doar citește payload-ul, nu verifică).

export interface TicketPayload {
  f: string
  bd: string
  tid: string
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** Verifică semnătura și returnează payload-ul, sau null dacă biletul e invalid / modificat. */
export async function verifyTicket(raw: string, secret: string): Promise<TicketPayload | null> {
  const parts = raw.trim().split('.')
  if (parts.length !== 3 || parts[0] !== 'QU1') return null
  const [, payloadB64, sigHex] = parts
  if (!/^[A-Za-z0-9_-]+$/.test(payloadB64) || !/^[0-9a-fA-F]{64}$/.test(sigHex)) return null

  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'verify',
  ])
  // verify() compară în timp constant
  const ok = await crypto.subtle.verify('HMAC', key, hexToBytes(sigHex), enc.encode(payloadB64))
  if (!ok) return null

  try {
    const p = JSON.parse(new TextDecoder().decode(b64urlToBytes(payloadB64)))
    if (typeof p?.f !== 'string' || typeof p?.tid !== 'string' || typeof p?.bd !== 'string') return null
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.bd) || Number.isNaN(Date.parse(p.bd))) return null
    if (p.tid.length < 1 || p.tid.length > 64) return null
    return { f: p.f, bd: p.bd, tid: p.tid }
  } catch {
    return null
  }
}
