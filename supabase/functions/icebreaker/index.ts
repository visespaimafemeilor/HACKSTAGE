// Edge Function icebreaker (PA-03), o dată per echipă, cu cache în teams.icebreaker.
// request : {"teamId": "7c1e..."}   Authorization: Bearer <JWT>
// response: {"text": "..."}
// erori   : 401 UNAUTHENTICATED, 403 FORBIDDEN (nu ești în echipă), 400 BAD_INPUT
//
// Furnizorul: GEMINI_API_KEY (Gemini) sau ANTHROPIC_API_KEY (Claude), vezi providerFromEnv.
// Fără cheie sau dacă LLM-ul nu răspunde în 6 s, se folosește un template.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { apiError, corsHeaders, json } from '../_shared/http.ts'
import { generateIcebreaker, providerFromEnv, type AgeGroup } from '../_shared/icebreaker.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const llm = providerFromEnv((name) => Deno.env.get(name))
console.log(llm ? `icebreaker: furnizor ${llm.kind}${llm.kind === 'gemini' ? ` (${llm.model})` : ''}` : 'icebreaker: nicio cheie LLM, folosesc doar template-uri')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return apiError('BAD_INPUT', 'Folosește POST.', 405)

  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!jwt) return apiError('UNAUTHENTICATED', 'Lipsește autentificarea.', 401)
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt)
  if (userErr || !userData.user) return apiError('UNAUTHENTICATED', 'Sesiune invalidă.', 401)

  let teamId: unknown
  try {
    teamId = (await req.json())?.teamId
  } catch {
    return apiError('BAD_INPUT', 'Corpul cererii nu e JSON valid.')
  }
  if (typeof teamId !== 'string' || !UUID.test(teamId)) return apiError('BAD_INPUT', 'teamId lipsește sau e invalid.')

  // doar membrii echipei pot cere icebreaker-ul
  const { data: membership } = await admin
    .from('team_members')
    .select('team_id')
    .eq('user_id', userData.user.id)
    .eq('team_id', teamId)
    .maybeSingle()
  if (!membership) return apiError('FORBIDDEN', 'Nu ești în această echipă.', 403)

  const { data: team, error: teamErr } = await admin
    .from('teams')
    .select('id, age_group, icebreaker')
    .eq('id', teamId)
    .single()
  if (teamErr || !team) return apiError('FORBIDDEN', 'Echipa nu există.', 403)

  // cache: textul se generează o singură dată per echipă
  if (team.icebreaker) return json({ text: team.icebreaker })

  const { data: artists, error: artErr } = await admin.rpc('team_common_artists', { p_team: teamId })
  if (artErr) console.error('team_common_artists a eșuat', artErr)

  const result = await generateIcebreaker({
    artists: (artists as string[] | null) ?? [],
    ageGroup: team.age_group as AgeGroup,
    seed: teamId,
    llm,
  })
  console.log(`icebreaker ${teamId}: ${result.source}${result.reason ? ` (${result.reason})` : ''}`)

  // dacă doi membri cer simultan, primul text salvat câștigă și toți îl văd pe același
  await admin.from('teams').update({ icebreaker: result.text }).eq('id', teamId).is('icebreaker', null)
  const { data: saved } = await admin.from('teams').select('icebreaker').eq('id', teamId).single()

  return json({ text: saved?.icebreaker ?? result.text })
})
