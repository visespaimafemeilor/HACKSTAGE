import { uuid } from '../../lib/uuid'
// Sesiunea pe Supabase, minimă: utilizator anonim + profil prin Edge Function claim-ticket.
// Adăugat pentru ca harta să meargă cu VITE_USE_MOCKS=false. BE-08 (user) îl poate înlocui.
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { toApiError } from '../../services/supabase-errors'
import type { Profile } from '../../types'
import type { UserApi } from './api.mock.user'

const PROFILE_COLS = 'id, display_name, age_group, festival_id, artists, is_ghost, avatar_path'
const AVATARS = 'avatars'

/** Calea din bucket → URL public (sau null). O folosește și harta pentru jucătorii solo. */
export function avatarUrl(path: string | null | undefined): string | null {
  return path ? supabase().storage.from(AVATARS).getPublicUrl(path).data.publicUrl : null
}

type ProfileRow = Omit<Profile, 'avatar_url'> & { avatar_path: string | null }
const toProfile = ({ avatar_path, ...p }: ProfileRow): Profile => ({ ...p, avatar_url: avatarUrl(avatar_path) })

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
    return data ? toProfile(data as ProfileRow) : null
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

  async updateProfile(patch) {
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
