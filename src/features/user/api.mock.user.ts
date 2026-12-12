import { uuid } from '../../lib/uuid'
// Mock pentru partea de utilizator: oglinda Edge Function claim-ticket + update profil.
// Starea stă în localStorage.

import { delay, load, save } from '../../services/mock-utils'
import type { Api } from '../../services/api'
import {
  ApiError,
  ARTISTS_MAX,
  ARTISTS_MIN,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  type ClaimTicketRequest,
  type Festival,
  type Profile,
  type ProfilePatch,
} from '../../types'
import festivals from './data/festivals.json'
import { AVATAR_MAX_BYTES, AVATAR_TYPE, blobToDataUrl } from './avatarImage'
import { computeAgeGroup, hmacHex, parseTicket } from './ticket'
import { aboutFromPatch, aboutOf, aboutPatchError, cleanAbout } from './aboutMe'

export type UserApi = Pick<Api, 'getSession' | 'claimTicket' | 'resumeTicket' | 'updateProfile' | 'setAvatar' | 'removeAvatar' | 'signOut'>

/** Doar pentru mock. Secretul real (TICKET_SECRET) stă exclusiv în Edge Function. */
const DEV_TICKET_SECRET = 'queueup-dev-secret'

const SESSION_KEY = 'qu.session'
const CLAIMS_KEY = 'qu.claims' // tid -> Profile (simulează tabelul de bilete folosite)

function sessionTid(): string | null {
  return load<string | null>(SESSION_KEY, null)
}

/** Profilul sesiunii curente: îl pot folosi și mock-urile celorlalte feature-uri. */
export function currentProfile(): Profile | null {
  const tid = sessionTid()
  if (!tid) return null
  const p = load<Record<string, Profile>>(CLAIMS_KEY, {})[tid]
  // profilurile salvate înainte de întrebările „despre tine” nu au câmpurile
  return p ? { ...p, ...aboutOf(p) } : null
}

function validateName(name: unknown): string {
  const n = typeof name === 'string' ? name.trim() : ''
  if (n.length < DISPLAY_NAME_MIN || n.length > DISPLAY_NAME_MAX) {
    throw new ApiError('BAD_INPUT', `Numele trebuie să aibă între ${DISPLAY_NAME_MIN} și ${DISPLAY_NAME_MAX} caractere.`)
  }
  return n
}

function validateArtists(artists: unknown): string[] {
  if (!Array.isArray(artists)) throw new ApiError('BAD_INPUT', 'Lista de artiști lipsește.')
  const unique = [...new Set(artists.filter((a): a is string => typeof a === 'string').map((a) => a.trim()))].filter(
    Boolean,
  )
  if (unique.length < ARTISTS_MIN || unique.length > ARTISTS_MAX) {
    throw new ApiError('BAD_INPUT', `Alege între ${ARTISTS_MIN} și ${ARTISTS_MAX} artiști.`)
  }
  return unique
}

function saveMine(tid: string, next: Profile): Profile {
  const claims = load<Record<string, Profile>>(CLAIMS_KEY, {})
  claims[tid] = next
  save(CLAIMS_KEY, claims)
  return next
}

export const userMock: UserApi = {
  async getSession() {
    await delay(50)
    return currentProfile()
  },

  // Oglinda Edge Function claim-ticket.
  async claimTicket({ ticket, displayName, artists, about }: ClaimTicketRequest) {
    await delay()
    const parsed = parseTicket(ticket ?? '')
    if (!parsed) throw new ApiError('INVALID_TICKET', 'Biletul nu are formatul corect.')

    const expected = await hmacHex(DEV_TICKET_SECRET, parsed.payloadB64)
    if (expected !== parsed.signature) throw new ApiError('INVALID_TICKET', 'Semnătura biletului nu e validă.')

    const festival = (festivals as Festival[]).find((f) => f.id === parsed.payload.f)
    if (!festival) throw new ApiError('INVALID_TICKET', 'Festival necunoscut.')

    const name = validateName(displayName)
    const list = validateArtists(artists)
    const answers = about === undefined || about === null ? null : cleanAbout(about)
    if (typeof answers === 'string') throw new ApiError('BAD_INPUT', answers)

    const age_group = computeAgeGroup(parsed.payload.bd, festival.starts_on)
    if (!age_group) throw new ApiError('FORBIDDEN', 'QueueUp e disponibil de la 14 ani.')

    const claims = load<Record<string, Profile>>(CLAIMS_KEY, {})
    const existing = claims[parsed.payload.tid]

    // Același bilet pe alt dispozitiv / după instalarea PWA: profilul rămâne legat de tid.
    // Grupa și festivalul nu se schimbă niciodată; numele și artiștii se pot actualiza.
    // Fără răspunsuri (aplicație veche): la profil nou rămân goale, la unul existent rămân cum erau.
    const profile: Profile = existing
      ? { ...existing, ...aboutOf(existing), ...(answers ?? {}), display_name: name, artists: list }
      : {
          id: uuid(),
          display_name: name,
          age_group,
          festival_id: festival.id,
          artists: list,
          is_ghost: false,
          ...aboutOf(answers ?? {}),
        }

    claims[parsed.payload.tid] = profile
    save(CLAIMS_KEY, claims)
    save(SESSION_KEY, parsed.payload.tid)
    return profile
  },

  // Oglinda claim-ticket cu { resume: true }: doar biletele care au deja profil.
  async resumeTicket(ticket: string) {
    await delay()
    const parsed = parseTicket(ticket ?? '')
    if (!parsed) throw new ApiError('INVALID_TICKET', 'Biletul nu are formatul corect.')
    const expected = await hmacHex(DEV_TICKET_SECRET, parsed.payloadB64)
    if (expected !== parsed.signature) throw new ApiError('INVALID_TICKET', 'Semnătura biletului nu e validă.')
    if (!(festivals as Festival[]).some((f) => f.id === parsed.payload.f)) throw new ApiError('INVALID_TICKET', 'Festival necunoscut.')

    const existing = load<Record<string, Profile>>(CLAIMS_KEY, {})[parsed.payload.tid]
    if (!existing) return null
    save(SESSION_KEY, parsed.payload.tid)
    return existing
  },

  async updateProfile(patch: ProfilePatch) {
    await delay(150)
    const tid = sessionTid()
    const me = currentProfile()
    if (!tid || !me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')

    // Ca grant update (display_name, artists, is_ghost + răspunsurile „despre tine”): orice alt câmp e ignorat.
    const bad = aboutPatchError(patch)
    if (bad) throw new ApiError('BAD_INPUT', bad)
    const next: Profile = { ...me, ...aboutFromPatch(patch) }
    if (patch.display_name !== undefined) next.display_name = validateName(patch.display_name)
    if (patch.artists !== undefined) next.artists = validateArtists(patch.artists)
    if (patch.is_ghost !== undefined) next.is_ghost = Boolean(patch.is_ghost)

    return saveMine(tid, next)
  },

  // în mock poza stă ca data URL în profil; pe server e un fișier în bucket-ul avatars
  async setAvatar(image: Blob) {
    await delay(200)
    const tid = sessionTid()
    const me = currentProfile()
    if (!tid || !me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
    if (image.type !== AVATAR_TYPE) throw new ApiError('BAD_INPUT', 'Poza trebuie să fie JPEG.')
    if (image.size > AVATAR_MAX_BYTES) throw new ApiError('BAD_INPUT', 'Poza e prea mare.')
    return saveMine(tid, { ...me, avatar_url: await blobToDataUrl(image) })
  },

  async removeAvatar() {
    await delay(150)
    const tid = sessionTid()
    const me = currentProfile()
    if (!tid || !me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
    return saveMine(tid, { ...me, avatar_url: null })
  },

  async signOut() {
    await delay(50)
    localStorage.removeItem(SESSION_KEY)
  },
}
