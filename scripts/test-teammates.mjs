// Test cap-coadă pentru „ne vedem pe hartă” (Supabase local, funcțiile pornite):
//   3 colege cu bilete NB-ECH1..3 intră la aceeași coadă fără boți de 18+, matching-ul le pune în aceeași
//   echipă, fiecare își vede colegele în teammate_positions; ghost mode ascunde; cine nu e în echipă nu vede.
// Rulare: npm run tickets (bilete în tickets/), apoi npm run test:teammates
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  execSync('supabase status -o env', { encoding: 'utf8' }).split('\n')
    .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
)
const URL = env.API_URL, ANON = env.ANON_KEY
const records = JSON.parse(readFileSync('tickets/tickets.json', 'utf8'))
const ticket = (tid) => records.find((r) => r.tid === tid).ticket
const QUEUE = 'roata-panoramica'
const ANCHOR = { 'roata-panoramica': [289, 528], lidl: [1085, 502] }

let failed = 0
const check = (ok, name, extra) => { console.log(`${ok ? '✅' : '❌'} ${name}`, ok ? '' : extra ?? ''); if (!ok) failed++ }

async function person(tid, name, artists, queue = QUEUE) {
  const sb = createClient(URL, ANON, { auth: { persistSession: false } })
  const { error: e1 } = await sb.auth.signInAnonymously(); if (e1) throw e1
  const { error: e2 } = await sb.functions.invoke('claim-ticket', { body: { ticket: ticket(tid), displayName: name, artists } })
  if (e2) throw new Error(`claim ${tid}: ${await e2.context?.text?.()}`)
  const { error: e3 } = await sb.rpc('join_queue', { p_queue: queue, p_x: ANCHOR[queue][0], p_y: ANCHOR[queue][1] }); if (e3) throw e3
  return sb
}
const positions = async (sb) => { const { data, error } = await sb.rpc('teammate_positions'); if (error) throw error; return data }
const match = async (sb) => { const { data, error } = await sb.rpc('match_queue'); if (error) throw error; return data }

const ana = await person('NB-ECH1', 'Ana', ['Ian', 'Nane', 'Oscar'])
check((await match(ana)) === null, 'prima la coadă: încă nu are cu cine face echipă')
const bia = await person('NB-ECH2', 'Bia', ['Ian', 'Nane', 'Azteca'])
const t2 = await match(bia)
check(t2?.members?.length === 2, 'a doua: echipă nouă cu prima', t2)
const vis = await person('NB-ECH3', 'Vis', ['Ian', 'Oscar', 'Azteca'])
const t3 = await match(vis)
check(t3?.id === t2?.id && t3.members.length === 3, 'a treia intră în aceeași echipă', t3)

const pa = await positions(ana)
check(pa.length === 3 && pa.filter((p) => p.is_me).length === 1, 'Ana se vede pe ea și pe cele 2 colege', pa)
check(pa.every((p) => p.queue_id === QUEUE), 'pozițiile au coada corectă')

await bia.from('profiles').update({ is_ghost: true }).eq('id', (await bia.auth.getUser()).data.user.id)
const pg = await positions(ana)
check(pg.length === 2 && !pg.some((p) => p.display_name === 'Bia'), 'Bia în ghost mode nu mai apare la Ana', pg)
check((await positions(bia)).some((p) => p.is_me), 'Bia se vede totuși pe ea')

const solo = await person('NB-ECH4', 'Solo', ['Delia', 'Inna', 'Smiley'], 'lidl')
const ps = await positions(solo)
check(ps.length === 1 && ps[0].is_me, 'cine nu e în echipă își vede doar propriul punct', ps)

const kid = await person('NB-0002', 'Kid', ['Ian', 'Nane', 'Oscar'])
check((await positions(kid)).length === 0, '14–15: teammate_positions întoarce []')

const anon = createClient(URL, ANON, { auth: { persistSession: false } })
const { error: eAnon } = await anon.rpc('teammate_positions')
check(!!eAnon, 'fără sesiune: refuzat')

console.log(failed ? `\n${failed} test(e) au picat` : '\nToate testele au trecut')
process.exit(failed ? 1 : 0)
