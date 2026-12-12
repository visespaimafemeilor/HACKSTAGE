// Edge Function claim-ticket (BE-04)
// request : {"ticket": "QU1....", "displayName": "Ana", "artists": ["Ian", ...],
//            "about": {"genres": [...], "interests": [...], "languages": [...], "looking_for": [...],
//                      "festival_vibe": "...", "social_style": "...", "play_style": "..."}}   (about e opțional)
//           Authorization: Bearer <JWT-ul utilizatorului anonim>
// response: Profile {"id", "display_name", "age_group", "festival_id", "artists", "is_ghost", + câmpurile din about}
// erori   : 400 INVALID_TICKET | TICKET_USED | BAD_INPUT, 401 UNAUTHENTICATED, 403 FORBIDDEN
//
// reintrare: {"ticket": "QU1....", "resume": true}  (fără nume / artiști)
//   → {"profile_id": "<uuid>"} dacă biletul are deja cont (profilul trece pe sesiunea curentă),
//     {"profile_id": null} dacă biletul e nou (clientul continuă cu onboarding-ul)

import { createClient } from 'npm:@supabase/supabase-js@2'
import { apiError, corsHeaders, json } from '../_shared/http.ts'
import { verifyTicket } from '../_shared/ticket.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const TICKET_SECRET = Deno.env.get('TICKET_SECRET')

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const STATUS: Record<string, number> = {
  INVALID_TICKET: 400,
  TICKET_USED: 400,
  BAD_INPUT: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return apiError('BAD_INPUT', 'Folosește POST.', 405)

  if (!TICKET_SECRET) {
    console.error('TICKET_SECRET lipsește din mediul funcției')
    return apiError('INTERNAL', 'Serverul nu e configurat.', 500)
  }

  // 1) cine apelează: utilizatorul anonim din JWT
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!jwt) return apiError('UNAUTHENTICATED', 'Lipsește autentificarea.', 401)
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt)
  if (userErr || !userData.user) return apiError('UNAUTHENTICATED', 'Sesiune invalidă.', 401)

  // 2) corpul cererii
  let body: { ticket?: unknown; displayName?: unknown; artists?: unknown; about?: unknown; resume?: unknown }
  try {
    body = await req.json()
  } catch {
    return apiError('BAD_INPUT', 'Corpul cererii nu e JSON valid.')
  }
  // reintrare: doar biletul, fără răspunsurile de la onboarding
  if (body.resume === true) {
    if (typeof body.ticket !== 'string') return apiError('BAD_INPUT', 'Trimite ticket.')
    const ticket = await verifyTicket(body.ticket, TICKET_SECRET)
    if (!ticket) return apiError('INVALID_TICKET', 'Biletul nu e valid.')
    const { data, error } = await admin.rpc('resume_ticket', {
      p_user: userData.user.id,
      p_tid: ticket.tid,
      p_festival: ticket.f,
    })
    if (error) {
      const code = error.message
      if (code in STATUS) return apiError(code, error.details || code, STATUS[code])
      console.error('resume_ticket a eșuat', error)
      return apiError('INTERNAL', 'Ceva n-a mers. Încearcă din nou.', 500)
    }
    return json({ profile_id: data ?? null })
  }

  if (typeof body.ticket !== 'string' || typeof body.displayName !== 'string' || !Array.isArray(body.artists)) {
    return apiError('BAD_INPUT', 'Trimite ticket, displayName și artists.')
  }
  if (!body.artists.every((a) => typeof a === 'string')) {
    return apiError('BAD_INPUT', 'Artiștii trebuie să fie text.')
  }
  // valorile din about le verifică claim_ticket (doar cele din listele cunoscute); aici doar forma
  if (body.about !== undefined && body.about !== null && (typeof body.about !== 'object' || Array.isArray(body.about))) {
    return apiError('BAD_INPUT', 'Răspunsurile despre tine nu sunt valide.')
  }

  // 3) semnătura biletului: un bilet editat nu trece de aici
  const payload = await verifyTicket(body.ticket, TICKET_SECRET)
  if (!payload) return apiError('INVALID_TICKET', 'Biletul nu e valid.')

  // 4) restul deciziilor (grupa, unicitatea biletului, validări) într-o singură tranzacție SQL
  const { data, error } = await admin.rpc('claim_ticket', {
    p_user: userData.user.id,
    p_tid: payload.tid,
    p_festival: payload.f,
    p_birth_date: payload.bd,
    p_display_name: body.displayName,
    p_artists: body.artists,
    p_about: body.about ?? null,
  })

  if (error) {
    const code = error.message
    if (code in STATUS) return apiError(code, error.details || code, STATUS[code])
    console.error('claim_ticket a eșuat', error)
    return apiError('INTERNAL', 'Ceva n-a mers. Încearcă din nou.', 500)
  }

  const p = data as Record<string, unknown>
  return json({
    id: p.id,
    display_name: p.display_name,
    age_group: p.age_group,
    festival_id: p.festival_id,
    artists: p.artists,
    is_ghost: p.is_ghost,
    genres: p.genres,
    interests: p.interests,
    languages: p.languages,
    looking_for: p.looking_for,
    festival_vibe: p.festival_vibe,
    social_style: p.social_style,
    play_style: p.play_style,
  })
})
