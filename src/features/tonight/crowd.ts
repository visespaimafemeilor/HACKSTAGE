// Sondajul „Pe cine vrei să vezi diseară?”: calculul aglomerării la scene, ca funcții pure.
// Aceeași formulă ca tonight_crowd() din supabase/migrations/20261213000000_tonight_crowd.sql;
// mock-ul o folosește direct, testele o verifică. Dacă schimbi ceva aici, schimbă și în SQL.

import { hashString } from '../../lib/rng'
import type { Lineup } from '../../data/schemas'
import type { CrowdLevel, TonightConcert, TonightCrowd } from '../../types'

/** Câte „voturi” valorează popularitatea artistului (din profiles.artists) în netezire. */
export const PRIOR_WEIGHT = 30
/** Sub atâtea răspunsuri azi nu arătăm cifre absolute (oameni), doar procente. */
export const MIN_RESPONSES = 20
/** Cât de devreme să ajungi, după nivel. */
export const ARRIVE_EARLY_MIN: Record<CrowdLevel, number> = { low: 0, medium: 10, high: 25, packed: 45 }

/** Aceleași praguri ca levelFor() de la cozi (density.ts) și queue_density din SQL. */
export function crowdLevel(people: number, capacity: number): CrowdLevel {
  const r = people / capacity
  if (r < 0.35) return 'low'
  if (r < 0.65) return 'medium'
  if (r < 0.9) return 'high'
  return 'packed'
}

/** Zile între două date YYYY-MM-DD (b − a). */
function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number)
  const [yb, mb, db] = b.split('-').map(Number)
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000)
}

/**
 * A câta zi din program se cântă la data `today`: în timpul festivalului e chiar ziua lui (1…n);
 * înainte și după, programul se reia ciclic, ca demo-ul să aibă mereu un „diseară”. Ca festival_tonight() din SQL.
 */
export function tonightDayIndex(startsOn: string, days: number, today: string): number {
  if (days < 1) return 0
  const off = daysBetween(startsOn, today)
  return (((off % days) + days) % days) + 1
}

/** Smoothed share: (voturi + 30 × fani/profiluri) / (răspunsuri + 30), maximum 1. */
export function smoothedShare(votes: number, respondents: number, fans: number, profiles: number): number {
  const prior = profiles > 0 ? fans / profiles : 0
  return Math.min(1, (votes + PRIOR_WEIGHT * prior) / (respondents + PRIOR_WEIGHT))
}

/** Oamenii estimați, rotunjiți la sute (ca în SQL). */
export function estimatePeople(share: number, attendance: number): number {
  return Math.round((share * attendance) / 100) * 100
}

/** Ora de sosire recomandată: „22:30” − 45 min → „21:45”. */
export function arriveBy(startsAt: string, earlyMin: number): string {
  const [h, m] = startsAt.split(':').map(Number)
  const t = (((h * 60 + m - earlyMin) % 1440) + 1440) % 1440
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

const norm = (s: string) => s.trim().toLowerCase()

export interface Voter {
  id: string
  /** artiștii din profil (nume, ca în profiles.artists) */
  artists: string[]
}

/**
 * Votul unui bot (doar în demo, cât e activ demo_crowd): ca un om, alege 1–3 artiști (câți, determinist pe zi),
 * întâi pe cei din profilul lui, apoi completează într-o ordine deterministă pe zi. Ca bot_ranked din tonight_crowd().
 */
export function botPicks(bot: Voter, concerts: { artist_id: string; artist_name: string }[], day: string): string[] {
  const liked = new Set(bot.artists.map(norm))
  const ranked = concerts
    .map((c) => ({ id: c.artist_id, fan: liked.has(norm(c.artist_name)), h: hashString(`${bot.id}:${day}:${c.artist_id}`) }))
    .sort((a, b) => Number(b.fan) - Number(a.fan) || a.h - b.h)
  const k = 1 + (hashString(`${bot.id}:${day}`) % 3)
  return ranked.slice(0, k).map((r) => r.id)
}

export interface CrowdInput {
  lineup: Lineup
  /** id → nume, pentru artiștii din program */
  artistNames: Map<string, string>
  startsOn: string
  /** ziua de azi, YYYY-MM-DD (ora României) */
  today: string
  /** voturile de azi: user → artiști (oameni + boți) */
  votes: Map<string, string[]>
  /** toate profilurile din festival, pentru popularitate */
  profiles: Voter[]
  /** cine întreabă (pentru `mine`) */
  me: string | null
}

/** Rezultatul sondajului de azi, ca tonight_crowd(); null dacă nu există program. */
export function computeTonightCrowd(input: CrowdInput): TonightCrowd | null {
  const { lineup, artistNames, startsOn, today, votes, profiles, me } = input
  const days = new Set(lineup.lineup.map((l) => l.day)).size
  const day = tonightDayIndex(startsOn, days, today)
  const tonight = lineup.lineup.filter((l) => l.day === day)
  if (!tonight.length) return null

  const attendance = lineup.expected_attendance.find((a) => a.day === day)?.people ?? null
  const respondents = [...votes.values()].filter((v) => v.length > 0).length
  const enough = respondents >= MIN_RESPONSES
  const myPicks = new Set(me ? votes.get(me) ?? [] : [])

  const concerts: TonightConcert[] = tonight.map((l) => {
    const stage = lineup.stages.find((s) => s.id === l.stage_id)!
    const name = artistNames.get(l.artist_id) ?? l.artist_id
    const n = norm(name)
    let count = 0
    for (const picks of votes.values()) if (picks.includes(l.artist_id)) count++
    const fans = profiles.filter((p) => p.artists.some((a) => norm(a) === n)).length
    const share = smoothedShare(count, respondents, fans, profiles.length)
    const people = attendance ? estimatePeople(share, attendance) : 0
    const level = crowdLevel(people, stage.capacity)
    return {
      artist_id: l.artist_id,
      artist_name: name,
      stage_id: stage.id,
      stage_name: stage.name,
      stage_x: stage.pos[0],
      stage_y: stage.pos[1],
      starts_at: l.starts_at,
      share: Math.round(share * 1000) / 1000,
      estimated_people: enough && attendance ? people : null,
      level,
      arrive_early_min: ARRIVE_EARLY_MIN[level],
      mine: myPicks.has(l.artist_id),
    }
  })
  concerts.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.stage_id.localeCompare(b.stage_id))
  return { day: today, festival_day: day, enough, voted: myPicks.size > 0, concerts }
}

// ── texte pentru UI ─────────────────────────────────────────────────────

export const CROWD_VERDICT: Record<CrowdLevel, string> = {
  low: 'Va fi loc',
  medium: 'Lume potrivită',
  high: 'Va fi aglomerat',
  packed: 'Va fi plin',
}

const ro = new Intl.NumberFormat('ro-RO')

/** „~11.400” (sau „sub 100”). */
export function peopleCount(people: number): string {
  return people < 100 ? 'sub 100' : `~${ro.format(people)}`
}

/** „~11.400 de oameni” (sau „sub 100 de oameni”). */
export const peopleText = (people: number) => `${peopleCount(people)} de oameni`

/** „38%” (sau „sub 1%”) */
export const percentText = (share: number) => (share < 0.005 ? 'sub 1%' : `${Math.round(share * 100)}%`)

/** „Va fi plin: ajunge pe la 21:45.” / „Va fi loc: poți veni la fix.” */
export function adviceText(c: Pick<TonightConcert, 'level' | 'arrive_early_min' | 'starts_at'>): string {
  const when = c.arrive_early_min > 0 ? `ajunge pe la ${arriveBy(c.starts_at, c.arrive_early_min)}` : 'poți veni la fix'
  return `${CROWD_VERDICT[c.level]}: ${when}.`
}

/** „~11.400 de oameni (38% din festival). Va fi plin: ajunge pe la 21:45.” Sub 20 de răspunsuri, doar procentul. */
export function concertSummary(c: Pick<TonightConcert, 'estimated_people' | 'share' | 'level' | 'arrive_early_min' | 'starts_at'>): string {
  const who = c.estimated_people != null
    ? `${peopleText(c.estimated_people)} (${percentText(c.share)} din festival)`
    : `${percentText(c.share)} dintre cei care au răspuns`
  return `${who}. ${adviceText(c)}`
}
