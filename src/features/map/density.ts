import type { Queue } from '../../data/schemas';
import type { QueueDensity } from '../../types';

/**
 * Contractul QueueDensity are doar {queue_id, count}. Nivelul și timpul de așteptare se derivă aici din date
 * statice publice (capacity, service_rate_per_min din queues.json), deci nu e logică de server în client.
 */
export type DensityLevel = 'low' | 'medium' | 'high' | 'packed';
export interface DensityView { queue_id: string; count: number; level: DensityLevel; wait_min: number }

export function levelFor(count: number, capacity: number): DensityLevel {
  const r = count / capacity;
  if (r < 0.35) return 'low';
  if (r < 0.65) return 'medium';
  if (r < 0.9) return 'high';
  return 'packed';
}

export function toDensityView(d: QueueDensity, q: Queue): DensityView {
  return { queue_id: d.queue_id, count: d.count, level: levelFor(d.count, q.capacity), wait_min: Math.round(d.count / q.service_rate_per_min) };
}
