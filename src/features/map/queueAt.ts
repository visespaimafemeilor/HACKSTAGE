import type { Queue } from '../../data/schemas';
import { pointInPolygon } from '../../lib/geo';
import type { PixelPoint } from '../../lib/mapCoords';

/** Coada atinsă (doar pentru UX; serverul re-verifică în join-queue). Ultima din listă câștigă la suprapuneri. */
export function queueAt(p: PixelPoint, queues: Queue[]): Queue | null {
  for (let i = queues.length - 1; i >= 0; i--) if (pointInPolygon([p.x, p.y], queues[i].polygon)) return queues[i];
  return null;
}
