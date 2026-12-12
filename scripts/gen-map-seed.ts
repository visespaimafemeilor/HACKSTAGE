/**
 * npm run seed:map  →  scrie supabase/seeds/map.sql
 * Cozile din queues.json + aceiași boți și aceleași echipe ca mock-ul (generateWorld, seed 42).
 * Boții sunt utilizatori anonimi în auth.users (profiles.id referă auth.users), cu profil, poziție și echipă.
 * Re-rulabil: totul e "on conflict do nothing / do update".
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { FestivalSchema, QueueSchema } from '../src/data/schemas'
import { generateWorld } from '../src/features/map/mock/world'

const root = process.cwd()
const festDir = join(root, 'src/data/festivals/nibiru')
const festival = FestivalSchema.parse(JSON.parse(readFileSync(join(festDir, 'festival.json'), 'utf8')))
const queues = z.array(QueueSchema).parse(JSON.parse(readFileSync(join(festDir, 'queues.json'), 'utf8')))
const artistNames = z.array(z.string()).parse(JSON.parse(readFileSync(join(root, 'src/features/user/data/artists.json'), 'utf8')))
const { bots, teams } = generateWorld(queues, artistNames)

/** uuid determinist din id-ul mock-ului (bot-01, team-1), ca seed-ul să fie stabil între rulări. */
function uuidFrom(key: string): string {
  const h = createHash('md5').update(`queueup:${key}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const q = (s: string) => `'${s.replace(/'/g, "''")}'`
const arr = (xs: string[]) => `array[${xs.map(q).join(', ')}]::text[]`
const json = (v: unknown) => `${q(JSON.stringify(v))}::jsonb`

const out: string[] = []
out.push(`-- GENERAT de scripts/gen-map-seed.ts (npm run seed:map). Nu edita de mână.
-- Festival: ${festival.id}. ${queues.length} cozi, ${bots.length} boți, ${teams.length} echipe.
`)

out.push('-- ─── cozi ───')
out.push(`insert into public.queues (id, festival_id, name, type, polygon, anchor, capacity, service_rate_per_min, demo_crowd) values`)
out.push(queues.map((x) => `  (${q(x.id)}, ${q(festival.id)}, ${q(x.name)}, ${q(x.type)}, ${json(x.polygon)}, ${json(x.anchor)}, ${x.capacity}, ${x.service_rate_per_min}, true)`).join(',\n'))
out.push(`on conflict (id) do update set name = excluded.name, type = excluded.type, polygon = excluded.polygon,
  anchor = excluded.anchor, capacity = excluded.capacity, service_rate_per_min = excluded.service_rate_per_min;
`)

out.push('-- ─── boți: utilizatori anonimi ───')
out.push(`insert into auth.users (instance_id, id, aud, role, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values`)
out.push(bots.map((b) => `  ('00000000-0000-0000-0000-000000000000', ${q(uuidFrom(b.id))}, 'authenticated', 'authenticated', true, '{"provider":"anonymous","bot":true}', '{}', now(), now())`).join(',\n'))
out.push('on conflict (id) do nothing;\n')

out.push(`insert into public.profiles (id, display_name, age_group, festival_id, artists, is_ghost) values`)
out.push(bots.map((b) => `  (${q(uuidFrom(b.id))}, ${q(b.display_name)}, ${q(b.age_group)}, ${q(festival.id)}, ${arr(b.artists)}, ${b.is_ghost})`).join(',\n'))
out.push('on conflict (id) do nothing;\n')

out.push(`insert into public.positions (user_id, queue_id, x, y) values`)
out.push(bots.map((b) => `  (${q(uuidFrom(b.id))}, ${q(b.queue_id)}, ${b.x}, ${b.y})`).join(',\n'))
out.push('on conflict (user_id) do update set queue_id = excluded.queue_id, x = excluded.x, y = excluded.y, updated_at = now();\n')

out.push('-- ─── echipe pre-formate (aceeași coadă + aceeași grupă) ───')
out.push(`insert into public.teams (id, festival_id, queue_id, age_group, name, color) values`)
out.push(teams.map((t) => `  (${q(uuidFrom(t.id))}, ${q(festival.id)}, ${q(t.queue_id)}, ${q(t.age_group)}, ${q(t.name)}, ${q(t.color)})`).join(',\n'))
out.push('on conflict (id) do nothing;\n')

out.push(`insert into public.team_members (user_id, team_id) values`)
out.push(teams.flatMap((t) => t.member_ids.map((m) => `  (${q(uuidFrom(m))}, ${q(uuidFrom(t.id))})`)).join(',\n'))
out.push('on conflict (user_id) do nothing;\n')

// snapshot pentru reset_demo(): echipele boților se readuc exact la starea asta
out.push(`-- ─── snapshot pentru reset-demo (reset_demo() readuce echipele boților la starea asta) ───`)
out.push(`insert into public.demo_seed_members (user_id, team_id) values`)
out.push(teams.flatMap((t) => t.member_ids.map((m) => `  (${q(uuidFrom(m))}, ${q(uuidFrom(t.id))})`)).join(',\n'))
out.push('on conflict (user_id) do update set team_id = excluded.team_id;\n')

mkdirSync(join(root, 'supabase/seeds'), { recursive: true })
const file = join(root, 'supabase/seeds/map.sql')
writeFileSync(file, out.join('\n'))
console.log(`✓ ${file}: ${queues.length} cozi, ${bots.length} boți, ${teams.length} echipe`)
