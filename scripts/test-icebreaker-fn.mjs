// Test cap-coadă pentru Edge Function icebreaker pe Supabase local.
// Folosire: npm run test:icebreaker-fn   (după `supabase start` și `npm run functions`)
// Folosește exemplul din plan: Ana, Radu, Mara, Dan în aceeași echipă.

import { createClient } from '@supabase/supabase-js'
import { execSync } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'

const env = Object.fromEntries(
  execSync('supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n')
    .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
)
const url = process.env.SUPABASE_URL ?? env.API_URL
const anon = process.env.SUPABASE_ANON_KEY ?? env.ANON_KEY ?? env.PUBLISHABLE_KEY
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SERVICE_ROLE_KEY ?? env.SECRET_KEY
const SECRET = process.env.TICKET_SECRET ?? 'queueup-dev-secret'
const admin = createClient(url, service, { auth: { persistSession: false } })

let failed = 0
function check(name, cond, extra) {
  console.log(`${cond ? '✅' : '❌'} ${name}${cond ? '' : '  ' + JSON.stringify(extra)}`)
  if (!cond) failed++
}

const run = randomUUID().slice(0, 6)
function ticket(bd) {
  const p = Buffer.from(JSON.stringify({ f: 'beach-please', bd, tid: `IB-${run}-${randomUUID().slice(0, 4)}` })).toString('base64url')
  return `QU1.${p}.${createHmac('sha256', SECRET).update(p).digest('hex')}`
}

async function person(name, bd, artists) {
  const client = createClient(url, anon, { auth: { persistSession: false } })
  const { data } = await client.auth.signInAnonymously()
  const token = data.session.access_token
  const res = await fetch(`${url}/functions/v1/claim-ticket`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anon, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ ticket: ticket(bd), displayName: name, artists }),
  })
  if (!res.ok) throw new Error(`claim-ticket ${name}: ${res.status} ${await res.text()}`)
  return { id: data.user.id, token, client }
}

async function icebreaker(who, teamId) {
  const res = await fetch(`${url}/functions/v1/icebreaker`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anon, Authorization: `Bearer ${who.token}` },
    body: JSON.stringify({ teamId }),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

const ana = await person('Ana', '2010-03-14', ['Ian', 'Bogdan DLP', 'Travis Scott', 'Azteca', 'Nane'])
const radu = await person('Radu', '2010-06-01', ['Ian', 'Nane', 'Azteca', 'Oscar'])
const mara = await person('Mara', '2010-09-09', ['Travis Scott', 'Playboi Carti', 'Ian'])
const dan = await person('Dan', '2011-01-20', ['Satra B.E.N.Z.', 'Oscar', 'Zhao'])
const vlad = await person('Vlad', '2005-09-20', ['Ian', 'Nane', 'Azteca', 'Travis Scott'])

// echipa se creează aici direct (match_user vine în BE-06)
const { data: team, error: teamErr } = await admin
  .from('teams')
  .insert({ festival_id: 'beach-please', queue_id: 'poarta-2', age_group: '16_17', name: 'Basul Rebel', color: '#E4572E' })
  .select()
  .single()
if (teamErr) throw teamErr
await admin.from('team_members').insert([ana, radu, mara, dan].map((p) => ({ user_id: p.id, team_id: team.id })))

const { data: common } = await admin.rpc('team_common_artists', { p_team: team.id })
check('artiștii comuni = cei pe care îi au minim 2 membri', JSON.stringify([...common].sort()) === JSON.stringify(['Azteca', 'Ian', 'Nane', 'Oscar', 'Travis Scott']), common)

const first = await icebreaker(ana, team.id)
check('membrul primește un icebreaker', first.status === 200 && typeof first.body?.text === 'string' && first.body.text.length > 5, first)
console.log(`   text: ${first.body?.text}`)

const second = await icebreaker(radu, team.id)
check('alt membru primește același text (cache)', second.body?.text === first.body?.text, second)

const { data: saved } = await admin.from('teams').select('icebreaker').eq('id', team.id).single()
check('textul e salvat în teams.icebreaker', saved?.icebreaker === first.body?.text, saved)

const outsider = await icebreaker(vlad, team.id)
check('cineva din afara echipei -> 403 FORBIDDEN', outsider.status === 403 && outsider.body?.error?.code === 'FORBIDDEN', outsider)

const bad = await icebreaker(ana, 'nu-e-uuid')
check('teamId invalid -> 400', bad.status === 400, bad)

// RLS: membrii își văd colegii, Vlad (18+) nu vede echipa de 16_17
const { data: mates } = await ana.client.from('profiles').select('display_name')
check('Ana își vede colegii de echipă', mates?.length === 4, mates)
const { data: vladTeams } = await vlad.client.from('teams').select('id').eq('id', team.id)
check('Vlad (18+) nu vede echipa de 16–17 ani', vladTeams?.length === 0, vladTeams)
const { error: writeErr } = await ana.client.from('teams').update({ icebreaker: 'hack' }).eq('id', team.id)
const { data: after } = await admin.from('teams').select('icebreaker').eq('id', team.id).single()
check('clientul nu poate rescrie icebreaker-ul', !!writeErr || after.icebreaker === first.body.text, { writeErr, after })

console.log(failed ? `\n${failed} test(e) au picat` : '\nToate testele au trecut')
process.exit(failed ? 1 : 0)
