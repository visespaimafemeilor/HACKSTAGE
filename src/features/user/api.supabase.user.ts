import { uuid } from '../../lib/uuid'
// Sesiunea pe Supabase, minimă: utilizator anonim + profil prin Edge Function claim-ticket.
// Adăugat pentru ca harta să meargă cu VITE_USE_MOCKS=false. BE-08 (user) îl poate înlocui.
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { toApiError } from '../../services/supabase-errors'
import type { Profile } from '../../types'
import type { UserApi } from './api.mock.user'
import { aboutPatchError } from './aboutMe'

const PROFILE_COLS =
  'id, display_name, age_group, festival_id, artists, is_ghost, avatar_path, genres, interests, languages, looking_for, festival_vibe, social_style, play_style'
const AVATARS = 'avatars'

// Bucket-ul e privat: o poză se vede doar cu URL semnat, iar Storage semnează doar pozele din festivalul și
// grupa ta (politica "avatars same group select"). URL-urile se țin minte ca harta (polling la 10 s) să nu
// descarce din nou aceeași poză la fiecare citire.
const SIGN_TTL_S = 60 * 60
const signed = new Map<string, { url: string; expires: number }>()

/** Căile din bucket → URL-uri semnate. O cale care nu poate fi semnată lipsește din rezultat. */
export async function avatarUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const now = Date.now()
  const out = new Map<string, string>()
  const missing: string[] = []
  for (const p of new Set(paths.filter((x): x is string => !!x))) {
    const hit = signed.get(p)
    if (hit && hit.expires > now + 60_000) out.set(p, hit.url)
    else missing.push(p)
  }
  if (missing.length) {
    const { data } = await supabase().storage.from(AVATARS).createSignedUrls(missing, SIGN_TTL_S)
    for (const r of data ?? []) {
      if (r.path && r.signedUrl && !r.error) {
        signed.set(r.path, { url: r.signedUrl, expires: now + SIGN_TTL_S * 1000 })
        out.set(r.path, r.signedUrl)
      }
    }
  }
  return out
}

export async function avatarUrl(path: string | null | undefined): Promise<string | null> {
  return path ? ((await avatarUrls([path])).get(path) ?? null) : null
}

type ProfileRow = Omit<Profile, 'avatar_url'> & { avatar_path: string | null }
const toProfile = async ({ avatar_path, ...p }: ProfileRow): Promise<Profile> => ({ ...p, avatar_url: await avatarUrl(avatar_path) })

async function readProfile(uid: string): Promise<Profile> {
  const { data, error } = await supabase().from('profiles').select(PROFILE_COLS).eq('id', uid).single()
  if (error) throw toApiError(error)
  return toProfile(data as ProfileRow)
}

/** Fișierul vechi nu mai e folosit: îl ștergem, dar dacă nu merge nu stricăm nimic. */
async function removeFile(path: string | null) {
  if (path) await supabase().storage.from(AVATARS).remove([path]).catch(() => {})
}

async function ensureUser(): Promise<string> {
  const sb = supabase()
  const { data } = await sb.auth.getSession()
  if (data.session) return data.session.user.id
  const { data: signed, error } = await sb.auth.signInAnonymously()
  if (error || !signed.user) throw toApiError(error ?? { message: 'UNAUTHENTICATED' })
  return signed.user.id
}

export const userSupabase: UserApi = {
  async getSession() {
    const uid = await ensureUser()
    const { data, error } = await supabase().from('profiles').select(PROFILE_COLS).eq('id', uid).maybeSingle()
    if (error) throw toApiError(error)
    return data ? await toProfile(data as ProfileRow) : null
  },

  async claimTicket(req) {
    await ensureUser()
    const { data, error } = await supabase().functions.invoke('claim-ticket', { body: req })
    if (error) {
      if (error instanceof FunctionsHttpError) {
        const body = (await error.context.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
        throw toApiError({ message: body?.error?.code, details: body?.error?.message })
      }
      throw toApiError(error)
    }
    return data as Profile
  },

  async resumeTicket(ticket) {
    await ensureUser()
    const { data, error } = await supabase().functions.invoke('claim-ticket', { body: { ticket, resume: true } })
    if (error) {
      if (error instanceof FunctionsHttpError) {
        const body = (await error.context.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
        throw toApiError({ message: body?.error?.code, details: body?.error?.message })
      }
      throw toApiError(error)
    }
    // profilul complet (cu poza) îl citim ca la getSession
    const found = (data as { profile_id?: string | null } | null)?.profile_id
    return found ? await readProfile(found) : null
  },

  async updateProfile(patch) {
    // aceleași reguli ca constrângerile din baza de date, dar cu un mesaj pe care îl înțelege omul
    const bad = aboutPatchError(patch)
    if (bad) throw toApiError({ message: 'BAD_INPUT', details: bad })
    const uid = await ensureUser()
    const { data, error } = await supabase().from('profiles').update(patch).eq('id', uid).select(PROFILE_COLS).single()
    if (error) throw toApiError(error)
    return toProfile(data as ProfileRow)
  },

  // întâi fișierul (în folderul tău din bucket), apoi set_avatar verifică și îl leagă de profil
  async setAvatar(image) {
    const uid = await ensureUser()
    const path = `${uid}/${uuid()}.jpg`
    const { error: upErr } = await supabase().storage.from(AVATARS).upload(path, image, { contentType: 'image/jpeg' })
    if (upErr) throw toApiError({ message: 'BAD_INPUT', details: 'Nu am putut încărca poza (max 300 KB, JPEG).' })
    const { data: old, error } = await supabase().rpc('set_avatar', { p_path: path })
    if (error) {
      await removeFile(path)
      throw toApiError(error)
    }
    await removeFile(old as string | null)
    return readProfile(uid)
  },

  async removeAvatar() {
    const uid = await ensureUser()
    const { data: old, error } = await supabase().rpc('clear_avatar')
    if (error) throw toApiError(error)
    await removeFile(old as string | null)
    return readProfile(uid)
  },

  async signOut() {
    await supabase().auth.signOut()
  },
}
