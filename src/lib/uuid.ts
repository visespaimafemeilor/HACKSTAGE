/**
 * UUID v4 care merge și pe http (de ex. `npm run dev` deschis de pe telefon la 192.168.x.x:5173).
 * Safari dă `crypto.randomUUID` doar în context sigur (https sau localhost); pe http e undefined.
 * `crypto.getRandomValues` există peste tot, așa că îl folosim când lipsește randomUUID.
 */
export function uuid(): string {
  const c = globalThis.crypto
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40 // versiunea 4
  b[8] = (b[8] & 0x3f) | 0x80 // varianta RFC 4122
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
