/**
 * Lumea mock, deterministă: aceeași sămânță → aceiași boți și aceleași echipe pe orice telefon.
 * Joacă rolul seed-ului din BE-07. Fără UI aici: doar funcții pure.
 */
import type { AgeGroup, Queue } from '../../data/schemas';
import { centroid, randomPointInPolygon } from '../../lib/geo';
import type { PixelTuple } from '../../lib/mapCoords';
import { hashString, mulberry32 } from '../../lib/rng';
import type { DensityLevel, QueueDensity } from '../../types';

export const WORLD_SEED = 42;
export const DENSITY_TICK_MS = 10_000;

export interface Bot {
  id: string;
  display_name: string;
  age_group: AgeGroup;
  artists: string[];
  queue_id: string;
  x: number;
  y: number;
  is_ghost: boolean;
  team_id: string | null;
}

export interface MockTeam {
  id: string;
  name: string;
  color: string;
  queue_id: string;
  age_group: AgeGroup;
  member_ids: string[];
}

const FIRST_NAMES = [
  'Ana', 'Radu', 'Mara', 'Dan', 'Ioana', 'Vlad', 'Bianca', 'Tudor', 'Ilinca', 'Matei', 'Irina', 'Andrei',
  'Sara', 'Luca', 'Daria', 'Mihai', 'Alexia', 'Stefan', 'Carla', 'Victor', 'Ema', 'Rares', 'Maia', 'David',
  'Sofia', 'Bogdan', 'Teodora', 'Cosmin', 'Antonia', 'Paul', 'Larisa', 'Eric', 'Delia', 'Sebi', 'Oana', 'Toma',
];
export const TEAM_NAMES = [
  'Basul Rebel', 'Ritmul Nopții', 'Valul Galactic', 'Drop-ul Perfect', 'Stelele de pe Plajă', 'Cometa Roz',
  'Echipa Encore', 'Refrenul Viu', 'Planeta Bass', 'Lunaticii', 'Nisip & Beat', 'Orbita Zero',
];
export const TEAM_COLORS = ['#E4572E', '#17BEBB', '#7B2CBF', '#2E86AB', '#F4A259', '#43AA8B', '#D7263D', '#3F88C5', '#EE6C4D', '#8338EC'];

/** Echipele pre-formate: aceeași coadă + aceeași grupă. Total 6 (cerința: 4–6). */
const TEAM_PLAN: { age: AgeGroup; size: number }[] = [
  { age: '18_plus', size: 4 }, { age: '18_plus', size: 3 }, { age: '18_plus', size: 5 },
  { age: '18_plus', size: 3 }, { age: '16_17', size: 4 }, { age: '16_17', size: 3 },
];
/** Boți fără echipă, pe grupe, ca totalul (52) să fie ~15% / ~30% / ~55%. */
const FREE_BOTS: Record<AgeGroup, number> = { '14_15': 8, '16_17': 9, '18_plus': 13 };

function weightedIndex(weights: number[], rng: () => number): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return weights.length - 1;
}

/** 3–10 artiști, ponderați după popularitate (ordinea din artists.json = popularitate descrescătoare). */
export function pickArtists(names: string[], rng: () => number, core: string[] = []): string[] {
  const n = 3 + Math.floor(rng() * 8);
  const out = new Set(core.slice(0, n));
  const weights = names.map((_, i) => 1 / Math.pow(i + 1, 0.8));
  while (out.size < Math.min(n, names.length)) {
    const i = weightedIndex(weights, rng);
    out.add(names[i]);
  }
  return [...out];
}

export function generateWorld(queues: Queue[], artistNames: string[], seed = WORLD_SEED): { bots: Bot[]; teams: MockTeam[] } {
  const rng = mulberry32(seed);
  const bots: Bot[] = [];
  const teams: MockTeam[] = [];
  const qWeights = queues.map((q) => q.capacity);
  let n = 0;
  const makeBot = (age: AgeGroup, q: Queue, core: string[] = [], team_id: string | null = null): Bot => {
    const [x, y] = randomPointInPolygon(q.polygon, rng);
    const i = n++;
    return {
      id: `bot-${String(i + 1).padStart(2, '0')}`,
      display_name: FIRST_NAMES[i % FIRST_NAMES.length] + (i >= FIRST_NAMES.length ? ` ${Math.floor(i / FIRST_NAMES.length) + 1}` : ''),
      age_group: age, artists: pickArtists(artistNames, rng, core), queue_id: q.id, x, y,
      is_ghost: rng() < 0.08, team_id,
    };
  };

  TEAM_PLAN.forEach((plan, t) => {
    const q = queues[weightedIndex(qWeights, rng)];
    const id = `team-${t + 1}`;
    const core = pickArtists(artistNames, rng).slice(0, 3); // artiști comuni ai echipei
    const members = Array.from({ length: plan.size }, () => makeBot(plan.age, q, core, id));
    bots.push(...members);
    teams.push({ id, name: TEAM_NAMES[t % TEAM_NAMES.length], color: TEAM_COLORS[t % TEAM_COLORS.length],
      queue_id: q.id, age_group: plan.age, member_ids: members.map((m) => m.id) });
  });

  const freeAges = (Object.entries(FREE_BOTS) as [AgeGroup, number][]).flatMap(([a, c]) => Array(c).fill(a) as AgeGroup[]);
  for (let i = freeAges.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [freeAges[i], freeAges[j]] = [freeAges[j], freeAges[i]]; }
  for (const age of freeAges) bots.push(makeBot(age, queues[weightedIndex(qWeights, rng)]));

  return { bots, teams };
}

export function levelFor(count: number, capacity: number): DensityLevel {
  const r = count / capacity;
  if (r < 0.35) return 'low';
  if (r < 0.65) return 'medium';
  if (r < 0.9) return 'high';
  return 'packed';
}

/**
 * Densitatea = funcție pură de (coadă, tick = floor(now / 10 s)) + boții din coadă.
 * bază (per coadă) + boți + undă sin cu fază per coadă + zgomot cu seed → două telefoane văd aceleași numere.
 */
export function densityFor(q: Queue, botsInQueue: number, tick: number): QueueDensity {
  const h = hashString(q.id);
  const baseLoad = 0.25 + ((h % 1000) / 1000) * 0.5; // 0.25–0.75 din capacitate
  const period = 24 + (h % 25); // 4–8 minute
  const phase = ((h >>> 10) % 628) / 100;
  const wave = 0.3 * Math.sin((2 * Math.PI * tick) / period + phase);
  const noise = (mulberry32(h ^ Math.imul(tick, 2654435761))() * 2 - 1) * 0.08;
  const count = Math.max(0, Math.round(q.capacity * (baseLoad + wave + noise) + botsInQueue * 2));
  return { queue_id: q.id, count, level: levelFor(count, q.capacity), wait_min: Math.round(count / q.service_rate_per_min) };
}

export function jaccard(a: string[], b: string[]): number {
  const A = new Set(a), B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  const union = new Set([...A, ...B]).size;
  return union === 0 ? 0 : inter / union;
}

/** Artiștii pe care îi au cel puțin doi membri (plan §4), după frecvență. */
export function commonArtists(lists: string[][]): string[] {
  const freq = new Map<string, number>();
  for (const l of lists) for (const a of new Set(l)) freq.set(a, (freq.get(a) ?? 0) + 1);
  return [...freq.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([a]) => a);
}

export function centerOf(points: PixelTuple[]): PixelTuple {
  const [x, y] = centroid(points);
  return [Math.round(x), Math.round(y)];
}
