/**
 * npm run validate:data
 * Verifică datele din src/data/festivals/<id>/: schemele zod, id-uri unice, poligoane în interiorul imaginii,
 * anchor în propriul poligon, POI-uri în imagine, întrebări cu artist_id existent, întrebările cu poze
 * (face-questions.json: răspunsul e artistul din lineup, poza e public/artist-faces/<festival>/<id>.webp, sub 40 KB).
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  ArtistSchema, FestivalSchema, LineupSchema, MapInfoSchema, PoiSchema, QuestionSchema, QueueSchema,
} from '../src/data/schemas';
import { pointInPolygon } from '../src/lib/geo';
import { checkFaceQuestions } from '../src/data/faceQuestions';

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
  if (existsSync(join(dir, 'lineup.json'))) {
    const lu = parse(LineupSchema, read(dir, 'lineup.json'), 'lineup.json');
    if (lu) {
      unique(lu.stages, 'lineup.json stages');
      const stageIds = new Set(lu.stages.map((s) => s.id));
      for (const s of lu.stages) if (!inImage(s.pos)) fail(`stage ${s.id}`, 'pos în afara imaginii');
      const days = new Set(lu.lineup.map((l) => l.day));
      const seen = new Set<string>();
      for (const l of lu.lineup) {
        if (!artistIds.has(l.artist_id)) fail(`lineup ziua ${l.day}`, `artist_id "${l.artist_id}" inexistent`);
        if (!stageIds.has(l.stage_id)) fail(`lineup ziua ${l.day}`, `stage_id "${l.stage_id}" inexistent`);
        const key = `${l.day}:${l.artist_id}`;
        if (seen.has(key)) fail('lineup.json', `${l.artist_id} cântă de două ori în ziua ${l.day}`);
        seen.add(key);
      }
      // zilele trebuie să fie 1..n (tonight_day din SQL face ciclul pe ele)
      for (let d = 1; d <= days.size; d++) if (!days.has(d)) fail('lineup.json', `lipsește ziua ${d}`);
      for (const d of days) if (!lu.expected_attendance.some((a) => a.day === d)) fail('lineup.json', `fără expected_attendance pentru ziua ${d}`);
      console.log(`  lineup: ${lu.lineup.length} concerte în ${days.size} zile, ${lu.stages.length} scene`);

      if (existsSync(join(dir, 'face-questions.json'))) {
        const fq = parse(z.array(QuestionSchema), read(dir, 'face-questions.json'), 'face-questions.json') ?? [];
        for (const e of checkFaceQuestions(fest, fq, artists, lu)) fail('face-questions.json', e);
        // placeholderele pentru mock (pozele reale stau în bucket-ul artist-faces, vezi supabase/README.md)
        for (const q of fq) {
          const file = join(process.cwd(), 'public/artist-faces', q.image ?? '');
          if (!existsSync(file)) console.warn(`  ! ${q.id}: lipsește public/artist-faces/${q.image} (mock-ul arată poza goală)`);
          else if (statSync(file).size > 40 * 1024) fail(`face ${q.id}`, `poza are peste 40 KB`);
        }
        console.log(`  face-questions: ${fq.length}`);
      }
    }
  }
  console.log(`  queues: ${queues.length}, pois: ${pois.length} (${pois.filter((p) => p.pos).length} cu poziție), artists: ${artists.length}`);
}

if (errors) { console.error(`\n${errors} erori.`); process.exit(1); }
console.log('\n✓ Date valide.');
