import type { Queue } from '../../data/schemas';
import type { QueueDensity } from '../../types';

export type Suggestion = { queue: Queue; wait_min: number; saves_min: number };

/** Bonus Waze: pentru o coadă high/packed, cea de același tip cu timpul cel mai mic, dacă economisești mult. */
export function suggestAlternative(queueId: string, queues: Queue[], density: Map<string, QueueDensity>): Suggestion | null {
  const q = queues.find((x) => x.id === queueId);
  const d = density.get(queueId);
  if (!q || !d || (d.level !== 'high' && d.level !== 'packed')) return null;
  let best: Suggestion | null = null;
  for (const alt of queues) {
    if (alt.id === q.id || alt.type !== q.type) continue;
    const ad = density.get(alt.id);
    if (!ad) continue;
    const saves = d.wait_min - ad.wait_min;
    const muchLower = ad.wait_min <= d.wait_min * 0.6 && saves >= 3;
    if (muchLower && (!best || ad.wait_min < best.wait_min)) best = { queue: alt, wait_min: ad.wait_min, saves_min: saves };
  }
  return best;
}
