// Întrebările „despre tine” de la onboarding: doar ce ajută la potrivirea cu alți oameni din coadă.
// Fără date sensibile (fără gen, religie, oraș, școală, text liber): doar gusturi și cum îți place să stai la festival.
//
// Id-urile de aici sunt și în baza de date (constrângerile din 20261212240000_profile_about.sql). Dacă schimbi
// o listă, schimb-o în ambele locuri: aboutMe.test.ts pică dacă nu se potrivesc.

import type { Profile, ProfileAbout } from '../../types'

export interface Choice<T extends string = string> {
  id: T
  label: string
}

export const GENRES = [
  { id: 'pop', label: 'Pop' },
  { id: 'hip-hop', label: 'Hip-hop' },
  { id: 'trap', label: 'Trap' },
  { id: 'rnb', label: 'R&B' },
  { id: 'rock', label: 'Rock' },
  { id: 'metal', label: 'Metal' },
  { id: 'indie', label: 'Indie / alternativ' },
  { id: 'electronic', label: 'Electronic / EDM' },
  { id: 'techno-house', label: 'Techno & house' },
  { id: 'drum-and-bass', label: 'Drum & bass' },
  { id: 'latino', label: 'Latino / reggaeton' },
  { id: 'jazz-soul', label: 'Jazz & soul' },
] as const satisfies readonly Choice[]

export const INTERESTS = [
  { id: 'gaming', label: 'Gaming' },
  { id: 'sports', label: 'Sport' },
  { id: 'dance', label: 'Dans' },
  { id: 'anime', label: 'Anime & manga' },
  { id: 'movies', label: 'Filme & seriale' },
  { id: 'art', label: 'Artă & design' },
  { id: 'photo', label: 'Foto & video' },
  { id: 'tech', label: 'Tech & programare' },
  { id: 'fashion', label: 'Modă' },
  { id: 'books', label: 'Cărți' },
  { id: 'travel', label: 'Călătorii' },
  { id: 'skate', label: 'Skate & BMX' },
  { id: 'making-music', label: 'Fac muzică' },
  { id: 'memes', label: 'Meme-uri' },
  { id: 'outdoors', label: 'Natură & drumeții' },
] as const satisfies readonly Choice[]

export const LANGUAGES = [
  { id: 'ro', label: 'Română' },
  { id: 'en', label: 'Engleză' },
  { id: 'hu', label: 'Maghiară' },
  { id: 'de', label: 'Germană' },
  { id: 'fr', label: 'Franceză' },
  { id: 'es', label: 'Spaniolă' },
  { id: 'it', label: 'Italiană' },
  { id: 'uk', label: 'Ucraineană' },
] as const satisfies readonly Choice[]

export const LOOKING_FOR = [
  { id: 'friends', label: 'Prieteni noi' },
  { id: 'squad', label: 'O gașcă pentru tot festivalul' },
  { id: 'concerts', label: 'Companie la concerte' },
  { id: 'battles', label: 'Echipă pentru battle-uri' },
  { id: 'queue-chat', label: 'Să treacă timpul la coadă' },
] as const satisfies readonly Choice[]

export const FESTIVAL_VIBES = [
  { id: 'front-row', label: 'În primul rând, lângă scenă' },
  { id: 'dance', label: 'Dansez toată noaptea' },
  { id: 'chill', label: 'Relaxat, mai din spate' },
  { id: 'explore', label: 'Explorez tot festivalul' },
] as const satisfies readonly Choice[]

/** În ordine: de la grupuri mici la grupuri mari (scorul folosește distanța dintre ele). */
export const SOCIAL_STYLES = [
  { id: 'small-group', label: 'Prefer grupuri mici' },
  { id: 'depends', label: 'Depinde de zi' },
  { id: 'big-group', label: 'Cu cât mai mulți, cu atât mai bine' },
] as const satisfies readonly Choice[]

export const PLAY_STYLES = [
  { id: 'competitive', label: 'Joc ca să câștig' },
  { id: 'casual', label: 'Joc pentru distracție' },
] as const satisfies readonly Choice[]

export type Genre = (typeof GENRES)[number]['id']
export type Interest = (typeof INTERESTS)[number]['id']
export type Language = (typeof LANGUAGES)[number]['id']
export type LookingFor = (typeof LOOKING_FOR)[number]['id']
export type FestivalVibe = (typeof FESTIVAL_VIBES)[number]['id']
export type SocialStyle = (typeof SOCIAL_STYLES)[number]['id']
export type PlayStyle = (typeof PLAY_STYLES)[number]['id']

/** Limitele listelor: minimul îl cere doar UI-ul (profilurile vechi au liste goale), maximul și serverul. */
export const ABOUT_LIMITS = {
  genres: { min: 1, max: 5 },
  interests: { min: 1, max: 6 },
  languages: { min: 1, max: 5 },
  looking_for: { min: 1, max: 3 },
} as const

export type AboutListField = keyof typeof ABOUT_LIMITS

export const ABOUT_LISTS: Record<AboutListField, readonly Choice[]> = {
  genres: GENRES,
  interests: INTERESTS,
  languages: LANGUAGES,
  looking_for: LOOKING_FOR,
}

export const ABOUT_SINGLES = {
  festival_vibe: FESTIVAL_VIBES,
  social_style: SOCIAL_STYLES,
  play_style: PLAY_STYLES,
} as const satisfies Record<string, readonly Choice[]>

export type AboutSingleField = keyof typeof ABOUT_SINGLES
export type AboutField = AboutListField | AboutSingleField

export const EMPTY_ABOUT: ProfileAbout = {
  genres: [],
  interests: [],
  languages: [],
  looking_for: [],
  festival_vibe: null,
  social_style: null,
  play_style: null,
}

/** Textele întrebărilor, la persoana a doua, ca restul aplicației. */
export const ABOUT_QUESTIONS: Record<AboutListField | AboutSingleField, { title: string; hint?: string }> = {
  genres: { title: 'Ce genuri asculți?', hint: 'Pe lângă artiștii din line-up.' },
  festival_vibe: { title: 'Cum stai la un concert?' },
  interests: { title: 'Ce-ți place în afară de muzică?', hint: 'Subiecte de discuție cu echipa.' },
  looking_for: { title: 'Ce cauți aici?' },
  languages: { title: 'Ce limbi vorbești?', hint: 'Ca să te punem cu oameni cu care te înțelegi.' },
  social_style: { title: 'Cum îți place să stai cu oamenii?' },
  play_style: { title: 'Cum joci battle-urile?' },
}

/** Toate câmpurile au minimul lor? (cele simple sunt opționale) */
export function fieldsReady(fields: AboutField[], value: ProfileAbout): boolean {
  return fields.every((f) => !(f in ABOUT_LIMITS) || value[f as AboutListField].length >= ABOUT_LIMITS[f as AboutListField].min)
}

export const MUSIC_FIELDS: AboutField[] = ['genres', 'festival_vibe']
export const YOU_FIELDS: AboutField[] = [
  'interests',
  'looking_for',
  'languages',
  'social_style',
  'play_style',
]
export const ALL_FIELDS = [...MUSIC_FIELDS, ...YOU_FIELDS]

/** Ce are un profil completat, pornind de la valorile goale (profilurile vechi nu au câmpurile). */
export function aboutOf(p: Partial<ProfileAbout>): ProfileAbout {
  return {
    genres: p.genres ?? [],
    interests: p.interests ?? [],
    languages: p.languages ?? [],
    looking_for: p.looking_for ?? [],
    festival_vibe: p.festival_vibe ?? null,
    social_style: p.social_style ?? null,
    play_style: p.play_style ?? null,
  }
}

/** Are tot ce cere onboarding-ul (minimul pe liste)? Profilurile vechi nu au, iar „Eu” le cere să completeze. */
export function isAboutComplete(p: Partial<ProfileAbout>): boolean {
  const a = aboutOf(p)
  return (Object.keys(ABOUT_LIMITS) as AboutListField[]).every((k) => a[k].length >= ABOUT_LIMITS[k].min)
}

export function labelOf(list: readonly Choice[], id: string | null | undefined): string {
  return list.find((c) => c.id === id)?.label ?? ''
}

/**
 * Curăță și verifică răspunsurile, ca funcția claim_ticket / constrângerile din baza de date:
 * valori cunoscute, fără duplicate, cel mult maximul. Întoarce un mesaj de eroare sau răspunsurile curate.
 */
export function cleanAbout(input: Partial<Record<keyof ProfileAbout, unknown>>): ProfileAbout | string {
  const out: ProfileAbout = { ...EMPTY_ABOUT }
  for (const k of Object.keys(ABOUT_LISTS) as AboutListField[]) {
    const raw = input[k]
    if (raw === undefined || raw === null) continue
    if (!Array.isArray(raw)) return `Răspuns invalid la ${k}.`
    const allowed = new Set(ABOUT_LISTS[k].map((c) => c.id))
    const vals = [...new Set(raw)]
    if (!vals.every((v): v is string => typeof v === 'string' && allowed.has(v))) return `Răspuns necunoscut la ${k}.`
    if (vals.length > ABOUT_LIMITS[k].max) return `Alege cel mult ${ABOUT_LIMITS[k].max} la ${k}.`
    ;(out[k] as string[]) = vals
  }
  for (const k of Object.keys(ABOUT_SINGLES) as AboutSingleField[]) {
    const raw = input[k]
    if (raw === undefined || raw === null) continue
    if (typeof raw !== 'string' || !ABOUT_SINGLES[k].some((c) => c.id === raw)) return `Răspuns necunoscut la ${k}.`
    ;(out as unknown as Record<string, string>)[k] = raw
  }
  return out
}

/** Pentru updateProfile: doar câmpurile trimise. null = în regulă, altfel mesajul de eroare. */
export function aboutPatchError(patch: Partial<Record<keyof ProfileAbout, unknown>>): string | null {
  const r = cleanAbout(patch)
  return typeof r === 'string' ? r : null
}

/** Câmpurile „despre tine” din patch, curățate (fără duplicate); celelalte lipsesc. Presupune patch valid. */
export function aboutFromPatch(patch: Partial<Record<keyof ProfileAbout, unknown>>): Partial<ProfileAbout> {
  const clean = cleanAbout(patch)
  if (typeof clean === 'string') return {}
  const out: Partial<ProfileAbout> = {}
  for (const k of Object.keys(EMPTY_ABOUT) as (keyof ProfileAbout)[]) {
    if (patch[k] !== undefined) (out as Record<string, unknown>)[k] = clean[k]
  }
  return out
}

// ─── scorul de potrivire ─────────────────────────────────────────────────
// Aceeași formulă ca public.match_score() din baza de date (testată în aboutMe.test.ts și supabase/tests/profile_about.sql).
// Între 0 și 1. Când lipsesc toate răspunsurile „despre tine”, ordinea e aceeași ca înainte (doar după artiști).

export const MATCH_WEIGHTS = {
  artists: 0.35,
  genres: 0.15,
  interests: 0.2,
  looking_for: 0.1,
  languages: 0.1,
  festival_vibe: 0.04,
  social_style: 0.03,
  play_style: 0.03,
} as const

type Matchable = Pick<Profile, 'artists'> & Partial<ProfileAbout>

export function jaccard(a: readonly string[], b: readonly string[]): number {
  const A = new Set(a)
  const B = new Set(b)
  const inter = [...A].filter((x) => B.has(x)).length
  const union = new Set([...A, ...B]).size
  return union === 0 ? 0 : inter / union
}

/** 1 dacă vorbiți o limbă comună, 0 dacă nu, 0.5 dacă unul dintre voi n-a spus. */
function languageScore(a: readonly string[], b: readonly string[]): number {
  if (!a.length || !b.length) return 0.5
  return a.some((x) => b.includes(x)) ? 1 : 0
}

/** La alegerile simple: 1 la fel, 0 diferit, 0.5 dacă lipsește una. */
function sameScore(a: string | null, b: string | null): number {
  if (!a || !b) return 0.5
  return a === b ? 1 : 0
}

function socialScore(a: string | null, b: string | null): number {
  const ia = SOCIAL_STYLES.findIndex((s) => s.id === a)
  const ib = SOCIAL_STYLES.findIndex((s) => s.id === b)
  if (ia < 0 || ib < 0) return 0.5
  return 1 - Math.abs(ia - ib) / 2
}

export function matchScore(x: Matchable, y: Matchable): number {
  const a = aboutOf(x)
  const b = aboutOf(y)
  const w = MATCH_WEIGHTS
  return (
    w.artists * jaccard(x.artists, y.artists) +
    w.genres * jaccard(a.genres, b.genres) +
    w.interests * jaccard(a.interests, b.interests) +
    w.looking_for * jaccard(a.looking_for, b.looking_for) +
    w.languages * languageScore(a.languages, b.languages) +
    w.festival_vibe * sameScore(a.festival_vibe, b.festival_vibe) +
    w.social_style * socialScore(a.social_style, b.social_style) +
    w.play_style * sameScore(a.play_style, b.play_style)
  )
}
