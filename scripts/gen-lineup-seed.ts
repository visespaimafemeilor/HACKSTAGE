/**
 * npm run seed:lineup  →  scrie supabase/seeds/lineup.sql
 * Scenele, programul și publicul așteptat din src/data/festivals/nibiru/lineup.json (aceleași date ca mock-ul).
 * Boții nu au voturi în seed: votul lor se calculează în tonight_crowd(), cât e activ demo_crowd.
 * Re-rulabil: totul e "on conflict do update".
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { ArtistSchema, FestivalSchema, LineupSchema } from '../src/data/schemas'

const root = process.cwd()
const festDir = join(root, 'src/data/festivals/nibiru')
const read = (f: string) => JSON.parse(readFileSync(join(festDir, f), 'utf8'))
const festival = FestivalSchema.parse(read('festival.json'))
const lineup = LineupSchema.parse(read('lineup.json'))
const artists = new Map(z.array(ArtistSchema).parse(read('artists.json')).map((a) => [a.id, a.name]))

const q = (s: string) => `'${s.replace(/'/g, "''")}'`
const f = q(festival.id)

const out: string[] = []
out.push(`-- GENERAT de scripts/gen-lineup-seed.ts (npm run seed:lineup). Nu edita de mână.
-- Festival: ${festival.id}. ${lineup.stages.length} scene, ${lineup.lineup.length} concerte, ${lineup.expected_attendance.length} zile.
`)

out.push('-- ─── scene ───')
out.push('insert into public.stages (id, festival_id, name, capacity, x, y) values')
out.push(lineup.stages.map((s) => `  (${q(s.id)}, ${f}, ${q(s.name)}, ${s.capacity}, ${s.pos[0]}, ${s.pos[1]})`).join(',\n'))
out.push(`on conflict (id) do update set festival_id = excluded.festival_id, name = excluded.name,
  capacity = excluded.capacity, x = excluded.x, y = excluded.y;
`)

out.push('-- ─── publicul așteptat pe zi ───')
out.push('insert into public.expected_attendance (festival_id, day, people) values')
out.push(lineup.expected_attendance.map((a) => `  (${f}, ${a.day}, ${a.people})`).join(',\n'))
out.push('on conflict (festival_id, day) do update set people = excluded.people;\n')

out.push('-- ─── program ───')
out.push(`delete from public.lineup where festival_id = ${f};`)
out.push('insert into public.lineup (festival_id, day, artist_id, artist_name, stage_id, starts_at) values')
out.push(lineup.lineup.map((l) => {
  const name = artists.get(l.artist_id)
  if (!name) throw new Error(`artist necunoscut: ${l.artist_id}`)
  return `  (${f}, ${l.day}, ${q(l.artist_id)}, ${q(name)}, ${q(l.stage_id)}, '${l.starts_at}')`
}).join(',\n'))
out.push(';\n')

mkdirSync(join(root, 'supabase/seeds'), { recursive: true })
const file = join(root, 'supabase/seeds/lineup.sql')
writeFileSync(file, out.join('\n'))
console.log(`✓ ${file}: ${lineup.stages.length} scene, ${lineup.lineup.length} concerte`)
