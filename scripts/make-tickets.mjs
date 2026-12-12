// Generează bilete QU1 semnate pentru demo (BE-04 / PA-05).
// Folosire: TICKET_SECRET=... node scripts/make-tickets.mjs > src/features/user/data/demo-tickets.json
// Fără TICKET_SECRET folosește secretul de dezvoltare, același ca în api.mock.ts.

import { createHmac } from 'node:crypto'

const secret = process.env.TICKET_SECRET ?? 'queueup-dev-secret'

const specs = [
  { label: 'Ana · 17 ani · Beach, Please!', f: 'beach-please', bd: '2010-03-14', tid: 'BP-0042' },
  { label: 'Ioana · 15 ani · Beach, Please!', f: 'beach-please', bd: '2012-05-01', tid: 'BP-0101' },
  { label: 'Vlad · 21 ani · Beach, Please!', f: 'beach-please', bd: '2005-09-20', tid: 'BP-0777' },
  { label: 'Radu · 16 ani · Nibiru', f: 'nibiru', bd: '2011-02-10', tid: 'NB-0016' },
  { label: 'Mara · 19 ani · Nibiru', f: 'nibiru', bd: '2008-01-30', tid: 'NB-0019' },
]

const tickets = specs.map(({ label, ...payload }) => {
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = createHmac('sha256', secret).update(p).digest('hex')
  return { label, ticket: `QU1.${p}.${sig}` }
})

console.log(JSON.stringify(tickets, null, 2))
