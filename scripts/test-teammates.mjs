// Test cap-coadă pentru „ne vedem pe hartă” (Supabase local, funcțiile pornite):
//   3 colege cu bilete de test intră la aceeași coadă fără boți de 18+, matching-ul le pune în aceeași
//   echipă, fiecare își vede colegele în teammate_positions; ghost mode ascunde; cine nu e în echipă nu vede.
// Rulare: npm run test:teammates (biletele de test se semnează aici, cu secretul de dezvoltare al funcțiilor locale)
import { createHmac, randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  execSync('supabase status -o env', { encoding: 'utf8' }).split('\n')
    .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
)
const URL = env.API_URL, ANON = env.ANON_KEY
const SECRET = process.env.TICKET_SECRET || 'queueup-dev-secret'
const RUN = randomUUID().slice(0, 8) // id-uri noi la fiecare rulare, ca testul să meargă și fără db reset
const BIRTH = { adult: '2003-01-11', kid: '2012-01-11' } // la Nibiru (5 aug 2027): 24 de ani / 15 ani
const ticket = (tid, bd = BIRTH.adult) => {
  const p = Buffer.from(JSON.stringify({ f: 'nibiru', bd, tid: `T-${RUN}-${tid}` })).toString('base64url')
  return `QU1.${p}.${createHmac('sha256', SECRET).update(p).digest('hex')}`
}
const QUEUE = 'roata-panoramica'
const ANCHOR = { 'roata-panoramica': [289, 528], lidl: [1085, 502], 'pizza-vibe': [646, 548] }

let failed = 0
const check = (ok, name, extra) => { console.log(`${ok ? '✅' : '❌'} ${name}`, ok ? '' : extra ?? ''); if (!ok) failed++ }

async function person(tid, name, artists, queue = QUEUE, bd) {
  const sb = createClient(URL, ANON, { auth: { persistSession: false } })
  const { error: e1 } = await sb.auth.signInAnonymously(); if (e1) throw e1
  const { error: e2 } = await sb.functions.invoke('claim-ticket', { body: { ticket: ticket(tid, bd), displayName: name, artists } })
  if (e2) throw new Error(`claim ${tid}: ${await e2.context?.text?.()}`)
  const { error: e3 } = await sb.rpc('join_queue', { p_queue: queue, p_x: ANCHOR[queue][0], p_y: ANCHOR[queue][1] }); if (e3) throw e3
  return sb
}
const positions = async (sb) => { const { data, error } = await sb.rpc('teammate_positions'); if (error) throw error; return data }
const match = async (sb, name = 'Echipa Test') => { const { data, error } = await sb.rpc('match_queue', { p_name: name }); if (error) throw error; return data }
const respond = async (sb, proposal, accept = true) => {
  const { data, error } = await sb.rpc('respond_match_proposal', { p_proposal: proposal.id, p_accept: accept }); if (error) throw error; return data
}

const ana = await person('ECH1', 'Ana', ['Ian', 'Nane', 'Oscar'])
check((await match(ana)) === null, 'prima la coadă: încă nu are cu cine face echipă')
const bia = await person('ECH2', 'Bia', ['Ian', 'Nane', 'Azteca'])
const p2 = await match(bia, 'Backstage Crew')
check(p2?.team_name === 'Backstage Crew' && p2.members.length === 2, 'a doua: propunere cu numele ales de ea, pentru amândouă', p2)
check((await respond(bia, p2)) === null, 'cât n-a acceptat și Ana, echipa nu se formează')
const t2 = await respond(ana, p2)
check(t2?.name === 'Backstage Crew' && t2.members.length === 2, 'Ana acceptă: echipa se formează cu numele ales', t2)
const vis = await person('ECH3', 'Vis', ['Ian', 'Oscar', 'Azteca'])
const p3 = await match(vis)
check(p3?.team_name === 'Backstage Crew', 'a treia primește propunerea să intre în echipa existentă', p3)
const t3 = await respond(vis, p3)
check(t3?.id === t2?.id && t3.members.length === 3, 'a treia acceptă și intră în aceeași echipă', t3)

const dan = await person('ECH5', 'Dan', ['Ian', 'Nane', 'Oscar'])
const p5 = await match(dan)
check(p5?.team_name === 'Backstage Crew', 'Dan primește propunerea pentru Backstage Crew', p5)
check((await respond(dan, p5, false)) === null, 'Dan refuză')
check((await match(dan)) === null, 'după refuz, Dan nu mai primește aceeași echipă (și nu e nimeni altcineva liber)')
check((await positions(ana)).length === 3, 'Dan n-a intrat în echipă')

const eva = await person('ECH6', 'Eva', ['Delia', 'Inna', 'Smiley'], 'lidl')
const fay = await person('ECH7', 'Fay', ['Delia', 'Inna', 'Spike'], 'lidl')
const p7 = await match(fay, 'Lidl Squad')
check(p7?.team_name === 'Lidl Squad' && p7.members.length === 2, 'Fay: propunere de echipă nouă cu Eva', p7)
check((await respond(eva, p7, false)) === null, 'Eva refuză propunerea')
check((await match(fay, 'Lidl Squad')) === null, 'după refuzul Evei, Fay nu mai e pusă cu ea')

const pa = await positions(ana)
check(pa.length === 3 && pa.filter((p) => p.is_me).length === 1, 'Ana se vede pe ea și pe cele 2 colege', pa)
check(pa.every((p) => p.queue_id === QUEUE), 'pozițiile au coada corectă')

await bia.from('profiles').update({ is_ghost: true }).eq('id', (await bia.auth.getUser()).data.user.id)
const pg = await positions(ana)
check(pg.length === 2 && !pg.some((p) => p.display_name === 'Bia'), 'Bia în ghost mode nu mai apare la Ana', pg)
check((await positions(bia)).some((p) => p.is_me), 'Bia se vede totuși pe ea')

const solo = await person('ECH4', 'Solo', ['Delia', 'Inna', 'Smiley'], 'pizza-vibe')
const ps = await positions(solo)
check(ps.length === 1 && ps[0].is_me, 'cine nu e în echipă își vede doar propriul punct', ps)

const kid = await person('KID', 'Kid', ['Ian', 'Nane', 'Oscar'], QUEUE, BIRTH.kid)
check((await positions(kid)).length === 0, '14–15: teammate_positions întoarce []')

const anon = createClient(URL, ANON, { auth: { persistSession: false } })
const { error: eAnon } = await anon.rpc('teammate_positions')
check(!!eAnon, 'fără sesiune: refuzat')

console.log(failed ? `\n${failed} test(e) au picat` : '\nToate testele au trecut')
process.exit(failed ? 1 : 0)
