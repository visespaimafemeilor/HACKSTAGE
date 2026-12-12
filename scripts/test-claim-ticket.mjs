// Teste pentru claim-ticket pe Supabase local.
// Folosire: npm run test:claim   (după `supabase start` și `npm run functions`)
// Citește SUPABASE_URL / SUPABASE_ANON_KEY din mediu sau din `supabase status -o env`.

import { createClient } from '@supabase/supabase-js'
import { execSync } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'

function localEnv() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
    return { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY }
  }
  const out = execSync('supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const env = Object.fromEntries(
    out
      .split('\n')
      .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  )
  return { url: env.API_URL, anon: env.ANON_KEY ?? env.PUBLISHABLE_KEY }
}

const { url, anon } = localEnv()
const SECRET = process.env.TICKET_SECRET ?? 'queueup-dev-secret'
const FN = `${url}/functions/v1/claim-ticket`

const run = randomUUID().slice(0, 6)
function makeTicket(f, bd, tid = `T-${run}-${randomUUID().slice(0, 4)}`) {
  const p = Buffer.from(JSON.stringify({ f, bd, tid })).toString('base64url')
  return `QU1.${p}.${createHmac('sha256', SECRET).update(p).digest('hex')}`
}

async function newUser() {
  const client = createClient(url, anon, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInAnonymously()
  if (error) throw new Error('signInAnonymously: ' + error.message)
  return { client, id: data.user.id, token: data.session.access_token }
}

async function claim(user, ticket, displayName = 'Ana', artists = ['Ian', 'Bogdan DLP', 'Travis Scott', 'Azteca', 'Nane']) {
  const headers = { 'Content-Type': 'application/json', apikey: anon }
  if (user) headers.Authorization = `Bearer ${user.token}`
  const res = await fetch(FN, { method: 'POST', headers, body: JSON.stringify({ ticket, displayName, artists }) })
  const body = await res.json().catch(() => null)
  return { status: res.status, body, code: body?.error?.code }
}

async function resume(user, ticket) {
  const headers = { 'Content-Type': 'application/json', apikey: anon }
  if (user) headers.Authorization = `Bearer ${user.token}`
  const res = await fetch(FN, { method: 'POST', headers, body: JSON.stringify({ ticket, resume: true }) })
  const body = await res.json().catch(() => null)
  return { status: res.status, body, code: body?.error?.code }
}

let failed = 0
function check(name, cond, extra) {
  console.log(`${cond ? '✅' : '❌'} ${name}${cond ? '' : '  ' + JSON.stringify(extra)}`)
  if (!cond) failed++
}

// ── grupe de vârstă (festival Beach, Please! începe pe 2027-07-08) ──────────
{
  const u = await newUser()
  const r = await claim(u, makeTicket('beach-please', '2010-03-14'))
  check('Ana, născută 2010-03-14 -> 16_17', r.status === 200 && r.body.age_group === '16_17' && r.body.id === u.id, r)
  check('profilul are festivalul din bilet', r.body?.festival_id === 'beach-please', r.body)
}
for (const [bd, group] of [
  ['2012-05-01', '14_15'],
  ['2009-07-08', '18_plus'], // împlinește 18 exact în prima zi de festival
  ['2009-07-09', '16_17'], // împlinește 18 a doua zi
  ['2005-09-20', '18_plus'],
]) {
  const r = await claim(await newUser(), makeTicket('beach-please', bd))
  check(`născut ${bd} -> ${group}`, r.body?.age_group === group, r)
}
{
  const r = await claim(await newUser(), makeTicket('beach-please', '2014-01-01'))
  check('sub 14 ani -> 403 FORBIDDEN', r.status === 403 && r.code === 'FORBIDDEN', r)
}

// ── bilete invalide ──────────────────────────────────────────────────────────
{
  const u = await newUser()
  const real = makeTicket('beach-please', '2010-03-14')
  const [, , sig] = real.split('.')
  const forgedPayload = Buffer.from(JSON.stringify({ f: 'beach-please', bd: '2000-03-14', tid: 'X' })).toString('base64url')
  let r = await claim(u, `QU1.${forgedPayload}.${sig}`)
  check('bilet cu data nașterii modificată -> INVALID_TICKET', r.status === 400 && r.code === 'INVALID_TICKET', r)
  r = await claim(u, 'nu e bilet')
  check('text oarecare -> INVALID_TICKET', r.code === 'INVALID_TICKET', r)
  r = await claim(u, makeTicket('alt-festival', '2010-03-14'))
  check('festival necunoscut -> INVALID_TICKET', r.code === 'INVALID_TICKET', r)
}

// ── validări ─────────────────────────────────────────────────────────────────
{
  const u = await newUser()
  let r = await claim(u, makeTicket('nibiru', '2010-03-14'), 'Ana', ['Ian', 'Nane'])
  check('2 artiști -> BAD_INPUT', r.code === 'BAD_INPUT', r)
  r = await claim(u, makeTicket('nibiru', '2010-03-14'), 'Ana', ['Ian', 'Ian', ' Ian ', 'Nane'])
  check('artiști duplicați nu se numără de două ori -> BAD_INPUT', r.code === 'BAD_INPUT', r)
  r = await claim(u, makeTicket('nibiru', '2010-03-14'), 'A')
  check('nume de 1 caracter -> BAD_INPUT', r.code === 'BAD_INPUT', r)
  r = await claim(null, makeTicket('nibiru', '2010-03-14'))
  check('fără autentificare -> 401', r.status === 401, r)
}

// ── același bilet: reclaim, reinstalare PWA, alt bilet pe același cont ──────
{
  const ticket = makeTicket('beach-please', '2010-03-14')
  const u1 = await newUser()
  const first = await claim(u1, ticket, 'Ana')
  let r = await claim(u1, ticket, 'Ana B', ['Ian', 'Nane', 'Oscar'])
  check('același utilizator, același bilet -> actualizează numele', r.body?.display_name === 'Ana B' && r.body?.id === u1.id, r)

  const u2 = await newUser() // aceeași persoană, aplicația instalată pe home screen
  r = await claim(u2, ticket, 'Ana')
  check('alt utilizator cu același bilet -> profilul trece pe el, grupa rămâne', r.body?.id === u2.id && r.body?.age_group === first.body.age_group, r)
  const { data: oldRows } = await u1.client.from('profiles').select('id')
  check('utilizatorul vechi nu mai are profil', oldRows?.length === 0, oldRows)

  r = await claim(u2, makeTicket('beach-please', '2005-09-20'))
  check('cont cu profil care încearcă alt bilet -> TICKET_USED', r.status === 400 && r.code === 'TICKET_USED', r)
}

// ── reintrare fără întrebări ({ resume: true }) ──────────────────────────────
{
  const ticket = makeTicket('nibiru', '2006-04-02')
  const u1 = await newUser()
  let r = await resume(u1, ticket)
  check('bilet nou -> profile_id null (urmează onboarding-ul)', r.status === 200 && r.body?.profile_id === null, r)
  const { data: none } = await u1.client.from('profiles').select('id')
  check('bilet nou -> nu se creează profil', none?.length === 0, none)

  await claim(u1, ticket, 'Mara', ['Ian', 'Nane', 'Inna', 'Azteca'])
  r = await resume(u1, ticket)
  check('același telefon -> profilul tău', r.body?.profile_id === u1.id, r)

  const u2 = await newUser() // browser șters / alt telefon
  r = await resume(u2, ticket)
  check('alt telefon -> profilul trece pe sesiunea nouă', r.status === 200 && r.body?.profile_id === u2.id, r)
  const { data: moved } = await u2.client.from('profiles').select('display_name, artists, age_group')
  check('numele, artiștii și grupa rămân cum erau', moved?.[0]?.display_name === 'Mara' && moved[0].artists.length === 4 && moved[0].age_group === '18_plus', moved)
  const { data: old } = await u1.client.from('profiles').select('id')
  check('telefonul vechi nu mai are profilul', old?.length === 0, old)

  const u3 = await newUser()
  await claim(u3, makeTicket('nibiru', '2007-01-01'), 'Vlad')
  r = await resume(u3, ticket)
  check('cont cu alt bilet -> TICKET_USED', r.status === 400 && r.code === 'TICKET_USED', r)

  const [, , sig] = ticket.split('.')
  const forged = Buffer.from(JSON.stringify({ f: 'nibiru', bd: '2006-04-02', tid: 'altul' })).toString('base64url')
  r = await resume(await newUser(), `QU1.${forged}.${sig}`)
  check('bilet falsificat -> INVALID_TICKET', r.status === 400 && r.code === 'INVALID_TICKET', r)
  r = await resume(null, ticket)
  check('fără autentificare -> 401', r.status === 401, r)

  const { error: rpcErr } = await u3.client.rpc('resume_ticket', { p_user: u3.id, p_tid: 'x', p_festival: 'nibiru' })
  check('nu poate apela resume_ticket direct (ocolind HMAC)', !!rpcErr, rpcErr)
}

// ── RLS și coloane protejate ─────────────────────────────────────────────────
{
  const u = await newUser()
  await claim(u, makeTicket('beach-please', '2012-05-01'), 'Ioana')
  const other = await newUser()
  await claim(other, makeTicket('beach-please', '2005-09-20'), 'Vlad')

  const { data: rows } = await u.client.from('profiles').select('id, age_group')
  check('vede doar propriul profil', rows?.length === 1 && rows[0].id === u.id, rows)

  const { error: ageErr } = await u.client.from('profiles').update({ age_group: '18_plus' }).eq('id', u.id)
  check('nu își poate schimba grupa', !!ageErr, ageErr)

  const { data: upd, error: nameErr } = await u.client
    .from('profiles')
    .update({ display_name: 'Ioana M', is_ghost: true })
    .eq('id', u.id)
    .select('display_name, is_ghost, age_group')
  check('își poate schimba numele și ghost mode', !nameErr && upd?.[0]?.display_name === 'Ioana M' && upd[0].is_ghost === true && upd[0].age_group === '14_15', nameErr ?? upd)

  const { data: tix } = await u.client.from('tickets').select('*')
  check('nu vede tabelul tickets', !tix || tix.length === 0, tix)

  const { error: insErr } = await u.client
    .from('profiles')
    .insert({ id: u.id, display_name: 'X', age_group: '18_plus', festival_id: 'nibiru', artists: ['a', 'b', 'c'] })
  check('nu poate insera profiluri direct', !!insErr, insErr)

  const { error: rpcErr } = await u.client.rpc('claim_ticket', {
    p_user: u.id, p_tid: 'hack', p_festival: 'nibiru', p_birth_date: '1990-01-01', p_display_name: 'Hack', p_artists: ['a', 'b', 'c'],
  })
  check('nu poate apela claim_ticket direct (ocolind HMAC)', !!rpcErr, rpcErr)
}

// ── concurență: același bilet trimis de 5 ori simultan ──────────────────────
{
  const u = await newUser()
  const ticket = makeTicket('nibiru', '2008-01-30')
  const results = await Promise.all(Array.from({ length: 5 }, () => claim(u, ticket, 'Mara')))
  check('5 apeluri simultane -> toate reușesc, un singur profil', results.every((r) => r.status === 200 && r.body.id === u.id), results.map((r) => r.status))
}

console.log(failed ? `\n${failed} test(e) au picat` : '\nToate testele au trecut')
process.exit(failed ? 1 : 0)
