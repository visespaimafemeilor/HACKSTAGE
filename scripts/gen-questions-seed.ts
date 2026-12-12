/**
 * npm run seed:questions  →  scrie supabase/seeds/questions.sql
 *
 * Pune întrebările pentru battle în tabelul public.questions (invizibil pentru client):
 *   - src/data/festivals/<festival>/questions.json  →  întrebările festivalului (ex. Nibiru, 68);
 *   - src/data/festivals/<festival>/face-questions.json → „Ghicește artistul”: kind 'face' + calea pozei
 *     în bucket-ul artist-faces (pozele se urcă separat, vezi supabase/README.md);
 *   - src/features/battle/data/questions.ts         →  întrebări generale (festival_id null), folosite
 *     de festivalurile care nu au încă destule întrebări ale lor (ex. Beach, Please!).
 * Re-rulabil: "on conflict do update".
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { QuestionSchema, type Question } from '../src/data/schemas'
import { QUESTIONS as GENERAL } from '../src/features/battle/data/questions'

const root = process.cwd()
const festRoot = join(root, 'src/data/festivals')

const q = (s: string) => `'${s.replace(/'/g, "''")}'`
const arr = (xs: string[]) => `array[${xs.map(q).join(', ')}]::text[]`

interface Row extends Question {
  festival_id: string | null
}

const rows: Row[] = []

// 1) întrebările fiecărui festival, validate cu aceeași schemă ca în aplicație
for (const festival of readdirSync(festRoot)) {
  for (const name of ['questions.json', 'face-questions.json']) {
    const file = join(festRoot, festival, name)
    if (!existsSync(file)) continue
    const list = z.array(QuestionSchema).parse(JSON.parse(readFileSync(file, 'utf8')))
    rows.push(...list.map((x) => ({ ...x, id: `${festival}:${x.id}`, festival_id: festival })))
  }
}

// 2) întrebările generale
rows.push(
  ...GENERAL.map((x, i) => ({
    id: `general:g${String(i + 1).padStart(3, '0')}`,
    kind: 'quiz' as const,
    text: x.text,
    options: [...x.options],
    correct: x.correct,
    festival_id: null,
  })),
)

const ids = new Set<string>()
for (const r of rows) {
  if (ids.has(r.id)) throw new Error(`id duplicat: ${r.id}`)
  ids.add(r.id)
}

const count = (f: string | null) => rows.filter((r) => r.festival_id === f).length
const faces = rows.filter((r) => r.kind === 'face').length
const festivals = [...new Set(rows.map((r) => r.festival_id).filter((f): f is string => !!f))]

const out = `-- GENERAT de scripts/gen-questions-seed.ts (npm run seed:questions). Nu edita de mână.
-- ${festivals.map((f) => `${f}: ${count(f)}`).join(', ')}, generale: ${count(null)}, dintre care cu poze: ${faces}.

insert into public.questions (id, festival_id, text, options, correct, artist_id, kind, image) values
${rows
  .map(
    (r) =>
      `  (${q(r.id)}, ${r.festival_id ? q(r.festival_id) : 'null'}, ${q(r.text)}, ${arr(r.options)}, ${r.correct}, ${r.artist_id ? q(r.artist_id) : 'null'}, ${q(r.kind)}, ${r.image ? q(r.image) : 'null'})`,
  )
  .join(',\n')}
on conflict (id) do update set festival_id = excluded.festival_id, text = excluded.text,
  options = excluded.options, correct = excluded.correct, artist_id = excluded.artist_id,
  kind = excluded.kind, image = excluded.image;
`

mkdirSync(join(root, 'supabase/seeds'), { recursive: true })
writeFileSync(join(root, 'supabase/seeds/questions.sql'), out)
console.log(`supabase/seeds/questions.sql: ${rows.length} întrebări (${festivals.map((f) => `${f} ${count(f)}`).join(', ')}, generale ${count(null)}, cu poze ${faces})`)
