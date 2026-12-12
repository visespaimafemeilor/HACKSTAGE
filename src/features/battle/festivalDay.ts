// Ziua festivalului, după ora României (Europe/Bucharest), ca text YYYY-MM-DD.
// Serverul folosește același fus în daily_leaderboard, deci un răspuns dat la 00:30 contează la ziua nouă.

export const FESTIVAL_TZ = 'Europe/Bucharest'

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: FESTIVAL_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })

/** Ziua (YYYY-MM-DD) în care cade momentul dat, la ora României. */
export function festivalDay(at: Date | number = Date.now()): string {
  return fmt.format(typeof at === 'number' ? new Date(at) : at)
}

/** Ziua de dinainte (-1) sau de după (+1). Calcul pe dată, fără ore, deci fără probleme la schimbarea orei. */
export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + delta))
  return t.toISOString().slice(0, 10)
}

/** „marți, 13 august” (sau „Azi” / „Ieri”), pentru titlul clasamentului. */
export function dayLabel(day: string, today = festivalDay()): string {
  if (day === today) return 'Azi'
  if (day === shiftDay(today, -1)) return 'Ieri'
  const [y, m, d] = day.split('-').map(Number)
  return new Intl.DateTimeFormat('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}
