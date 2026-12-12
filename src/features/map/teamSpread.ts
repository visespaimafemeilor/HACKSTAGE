import type { Queue } from '../../data/schemas';
import type { PixelTuple } from '../../lib/mapCoords';
import type { TeamMarker } from '../../types';

export const SPREAD_RADIUS = 16; // pixeli pe imagine

/**
 * Unde se desenează fiecare echipă. O echipă singură în coadă → centrul ei.
 * Mai multe echipe în aceeași coadă → pe un cerc în jurul anchor-ului, ordonate după team_id (offset determinist).
 */
export function spreadTeamMarkers(markers: TeamMarker[], queues: Queue[], radius = SPREAD_RADIUS): Map<string, PixelTuple> {
  const out = new Map<string, PixelTuple>();
  const byQueue = new Map<string, TeamMarker[]>();
  for (const m of markers) byQueue.set(m.queue_id, [...(byQueue.get(m.queue_id) ?? []), m]);
  for (const [qid, list] of byQueue) {
    const anchor = queues.find((q) => q.id === qid)?.anchor;
    if (list.length === 1 || !anchor) { for (const m of list) out.set(m.team_id, [m.x, m.y]); continue; }
    const sorted = [...list].sort((a, b) => a.team_id.localeCompare(b.team_id));
    sorted.forEach((m, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / sorted.length;
      out.set(m.team_id, [anchor[0] + radius * Math.cos(angle), anchor[1] + radius * Math.sin(angle)]);
    });
  }
  return out;
}
