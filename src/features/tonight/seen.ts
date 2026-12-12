// Cardul sondajului apare o dată pe zi: după vot sau „Sari” ținem minte ziua, pe profil, doar pe telefon.
// E doar o preferință de UI (nu un vot), deci stă în localStorage, nu pe server.

const KEY = 'qu.tonight.seen'

type Seen = Record<string, string>

function read(): Seen {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Seen) : {}
  } catch {
    return {}
  }
}

/** A văzut deja cardul azi (a votat sau a sărit). */
export function seenToday(profileId: string, day: string): boolean {
  return read()[profileId] === day
}

export function markSeen(profileId: string, day: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [profileId]: day }))
  } catch {
    // fără localStorage (mod privat): cardul poate reapărea, nu e grav
  }
}
