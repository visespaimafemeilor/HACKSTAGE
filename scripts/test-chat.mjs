// Test cap-coadă pentru chatul de echipă (Supabase local, funcțiile pornite):
//   Ana și Bia sunt în aceeași echipă, Cora în alta. Ana ascultă live team_messages: primește mesajul Biei,
//   dar nu și pe cel al Corei. Cora nu vede nimic din chatul Anei. 14–15: doar mesaje rapide.
//   Mesaje private: Ana îi scrie Biei (prietene), Bia îl primește live, necitite; Cora nu poate scrie / citi.
// Rulare: npm run test:chat
import { createHmac, randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  execSync('supabase status -o env', { encoding: 'utf8' }).split('\n')
    .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
)
const URL = env.API_URL, ANON = env.ANON_KEY
const SECRET = process.env.TICKET_SECRET || 'queueup-dev-secret'
const RUN = randomUUID().slice(0, 8)
const ticket = (tid, bd) => {
  const p = Buffer.from(JSON.stringify({ f: 'nibiru', bd, tid: `C-${RUN}-${tid}` })).toString('base64url')
  return `QU1.${p}.${createHmac('sha256', SECRET).update(p).digest('hex')}`
}

let failed = 0
const check = (ok, name, extra) => { console.log(`${ok ? '✅' : '❌'} ${name}`, ok ? '' : extra ?? ''); if (!ok) failed++ }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const must = ({ data, error }) => { if (error) throw error; return data }

async function person(tid, name, bd = '2003-01-11') {
  const sb = createClient(URL, ANON, { auth: { persistSession: false } })
  must(await sb.auth.signInAnonymously())
  const { error } = await sb.functions.invoke('claim-ticket', { body: { ticket: ticket(tid, bd), displayName: name, artists: ['Ian', 'Nane', 'Oscar'] } })
  if (error) throw new Error(`claim ${tid}: ${await error.context?.text?.()}`)
  return sb
}
const uid = async (sb) => (await sb.auth.getUser()).data.user.id

const ana = await person('A', 'Ana')
const bia = await person('B', 'Bia')
const cora = await person('C', 'Cora')
const team = must(await ana.rpc('create_team', { p_name: 'Chat Crew' }))
// Bia intră prin prieteni: cod + invitație
const code = must(await bia.rpc('my_friend_code'))
must(await ana.rpc('add_friend', { p_code: code }))
must(await bia.rpc('respond_friend_request', { p_user: await uid(ana), p_accept: true }))
await ana.rpc('invite_to_team', { p_user: await uid(bia) })
must(await bia.rpc('respond_invite', { p_team: team.id, p_accept: true }))
const coraTeam = must(await cora.rpc('create_team', { p_name: 'Altă echipă' }))

// Ana ascultă live chatul echipei ei
const received = []
await ana.realtime.setAuth((await ana.auth.getSession()).data.session.access_token)
const channel = ana.channel(`chat-${RUN}`)
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'team_messages', filter: `team_id=eq.${team.id}` }, (p) => received.push(p.new))
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'team_messages', filter: `team_id=eq.${coraTeam.id}` }, (p) => received.push(p.new))
await new Promise((resolve, reject) => {
  channel.subscribe((s) => (s === 'SUBSCRIBED' ? resolve() : s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? reject(new Error(s)) : null))
})
// după SUBSCRIBED, serverul realtime mai are nevoie de câteva secunde (mai ales la prima pornire) până
// trimite evenimentele din baza de date; în aplicație, useLive re-citește oricum la abonare și la polling
await sleep(3000)

const sent = must(await bia.rpc('send_team_message', { p_body: 'Sunt la Lidl, voi unde sunteți?' }))
check(sent.body === 'Sunt la Lidl, voi unde sunteți?' && sent.is_me, 'Bia trimite un mesaj', sent)
must(await cora.rpc('send_team_message', { p_preset: 'where' }))
for (let i = 0; i < 20 && !received.length; i++) await sleep(250)
await sleep(1000)
check(received.length === 1 && received[0].body === 'Sunt la Lidl, voi unde sunteți?', 'Ana primește live doar mesajul Biei, nu și pe al Corei', received)

const anaList = must(await ana.rpc('get_team_messages'))
check(anaList.length === 1 && anaList[0].display_name === 'Bia' && !anaList[0].is_me, 'Ana vede mesajul în chat', anaList)
const coraList = must(await cora.rpc('get_team_messages'))
check(coraList.length === 1 && coraList[0].preset === 'where', 'Cora vede doar chatul echipei ei', coraList)
const direct = must(await cora.from('team_messages').select('body'))
check(direct.length === 1, 'Cora nu poate citi direct mesajele altei echipe', direct)

const kid = await person('K', 'Kid', '2012-01-11')
must(await kid.rpc('create_team', { p_name: 'Kids' }))
const { error: kidText } = await kid.rpc('send_team_message', { p_body: 'salut' })
check(kidText?.message === 'FORBIDDEN', '14–15: text liber refuzat', kidText)
const kidPreset = must(await kid.rpc('send_team_message', { p_preset: 'five_min' }))
check(kidPreset.body === 'Ajung în 5 minute', '14–15: mesaj rapid trimis', kidPreset)

// ─── mesaje private (Ana și Bia sunt prietene; Cora nu le e prietenă) ───────
const dmGot = []
await bia.realtime.setAuth((await bia.auth.getSession()).data.session.access_token)
const dmChannel = bia.channel(`dm-${RUN}`)
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `to_user=eq.${await uid(bia)}` }, (p) => dmGot.push(p.new))
await new Promise((resolve, reject) => {
  dmChannel.subscribe((s) => (s === 'SUBSCRIBED' ? resolve() : s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? reject(new Error(s)) : null))
})
await sleep(3000)
const dm = must(await ana.rpc('send_direct_message', { p_to: await uid(bia), p_body: 'Ne vedem la scenă după concert?' }))
check(dm.is_me && dm.body === 'Ne vedem la scenă după concert?', 'Ana îi scrie privat Biei')
for (let i = 0; i < 20 && !dmGot.length; i++) await sleep(250)
check(dmGot.length === 1 && dmGot[0].body === 'Ne vedem la scenă după concert?', 'Bia primește mesajul privat live', dmGot)
const biaFriends = must(await bia.rpc('get_friends'))
check(biaFriends.find((f) => f.display_name === 'Ana')?.unread === 1, 'Bia are 1 mesaj necitit de la Ana', biaFriends)
const conv = must(await bia.rpc('get_direct_messages', { p_friend: await uid(ana) }))
check(conv.length === 1 && conv[0].display_name === 'Ana' && !conv[0].is_me, 'Bia vede conversația', conv)
check(must(await bia.rpc('get_friends')).find((f) => f.display_name === 'Ana')?.unread === 0, 'după citire, 0 necitite')
const { error: eCora } = await cora.rpc('send_direct_message', { p_to: await uid(ana), p_body: 'hei' })
check(eCora?.message === 'FORBIDDEN', 'Cora nu-i poate scrie Anei (nu sunt prietene)', eCora)
const coraSees = must(await cora.from('direct_messages').select('id'))
check(coraSees.length === 0, 'Cora nu vede mesajele private ale altora', coraSees)
await bia.removeChannel(dmChannel)

const anon = createClient(URL, ANON, { auth: { persistSession: false } })
const { error: eAnon } = await anon.rpc('get_team_messages')
check(!!eAnon, 'fără sesiune: refuzat')

await ana.removeChannel(channel)
console.log(failed ? `\n${failed} test(e) au picat` : '\nToate testele au trecut')
process.exit(failed ? 1 : 0)
