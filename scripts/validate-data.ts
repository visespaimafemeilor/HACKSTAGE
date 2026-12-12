/**
 * npm run validate:data
 * Verifică datele din src/data/festivals/<id>/: schemele zod, id-uri unice, poligoane în interiorul imaginii,
 * anchor în propriul poligon, POI-uri în imagine, întrebări cu artist_id existent.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  ArtistSchema, FestivalSchema, MapInfoSchema, PoiSchema, QuestionSchema, QueueSchema,
} from '../src/data/schemas';
import { pointInPolygon } from '../src/lib/geo';

const root = join(process.cwd(), 'src/data/festivals');
let errors = 0;
const fail = (where: string, msg: string) => { errors++; console.error(`  ✗ ${where}: ${msg}`); };
const read = (dir: string, f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));

function parse<T>(schema: z.ZodType<T>, data: unknown, where: string): T | null {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  for (const i of r.error.issues) fail(where, `${i.path.join('.') || '(root)'}: ${i.message}`);
  return null;
}

function unique(items: { id: string }[], where: string) {
  const seen = new Set<string>();
  for (const it of items) {
    if (seen.has(it.id)) fail(where, `id duplicat "${it.id}"`);
    seen.add(it.id);
  }
}

for (const fest of readdirSync(root)) {
  const dir = join(root, fest);
  console.log(`\n▶ ${fest}`);
  const festival = parse(FestivalSchema, read(dir, 'festival.json'), 'festival.json');
  if (festival && festival.id !== fest) fail('festival.json', `id "${festival.id}" ≠ folder "${fest}"`);
  const map = parse(MapInfoSchema, read(dir, 'map.json'), 'map.json');
  if (map && !existsSync(join(process.cwd(), 'public', map.image))) fail('map.json', `imaginea ${map.image} lipsește din public/`);
  const W = map?.width ?? Infinity, H = map?.height ?? Infinity;
  const inImage = ([x, y]: [number, number]) => x >= 0 && y >= 0 && x <= W && y <= H;

  const queues = parse(z.array(QueueSchema), read(dir, 'queues.json'), 'queues.json') ?? [];
  unique(queues, 'queues.json');
  for (const q of queues) {
    const bad = q.polygon.filter((p) => !inImage(p));
    if (bad.length) fail(`queue ${q.id}`, `${bad.length} vârfuri în afara imaginii ${W}x${H}`);
    if (!pointInPolygon(q.anchor, q.polygon)) fail(`queue ${q.id}`, `anchor ${JSON.stringify(q.anchor)} nu e în poligon`);
  }
  if (queues.length < 12 || queues.length > 16) console.warn(`  ! queues.json: ${queues.length} cozi (ținta e 12–16)`);

  const pois = parse(z.array(PoiSchema), read(dir, 'pois.json'), 'pois.json') ?? [];
  unique(pois, 'pois.json');
  for (const p of pois) if (p.pos && !inImage(p.pos)) fail(`poi ${p.id}`, `pos în afara imaginii`);

  const artists = parse(z.array(ArtistSchema), read(dir, 'artists.json'), 'artists.json') ?? [];
  unique(artists, 'artists.json');
  const artistIds = new Set(artists.map((a) => a.id));

  if (existsSync(join(dir, 'questions.json'))) {
    const qs = parse(z.array(QuestionSchema), read(dir, 'questions.json'), 'questions.json') ?? [];
    unique(qs, 'questions.json');
    for (const q of qs) {
      if (new Set(q.options).size !== 4) fail(`question ${q.id}`, 'opțiuni duplicate');
      if (q.artist_id && !artistIds.has(q.artist_id)) fail(`question ${q.id}`, `artist_id "${q.artist_id}" inexistent`);
    }
    if (qs.length < 60) console.warn(`  ! questions.json: ${qs.length} întrebări (ținta e 60+)`);
    console.log(`  questions: ${qs.length}`);
  }
  console.log(`  queues: ${queues.length}, pois: ${pois.length} (${pois.filter((p) => p.pos).length} cu poziție), artists: ${artists.length}`);
}

if (errors) { console.error(`\n${errors} erori.`); process.exit(1); }
console.log('\n✓ Date valide.');
