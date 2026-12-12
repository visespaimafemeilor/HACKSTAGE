import type { Queue } from '../../data/schemas';
import type { PixelTuple } from '../../lib/mapCoords';
import type { PlayerMarker } from '../../types';

/** Jucătorii solo stau pe un cerc mai larg decât echipele (SPREAD_RADIUS = 16), ca să nu se suprapună. */
export const PLAYER_RING = 30;

/**
 * Unde se desenează fiecare jucător solo. Serverul trimite doar coada (anchor-ul ei), nu punctul exact,
 * deci jucătorii din aceeași coadă se așază pe un cerc în jurul anchor-ului, în ordinea user_id.
 */
export function spreadPlayers(players: PlayerMarker[], queues: Queue[], radius = PLAYER_RING): Map<string, PixelTuple> {
  const out = new Map<string, PixelTuple>();
  const byQueue = new Map<string, PlayerMarker[]>();
  for (const p of players) byQueue.set(p.queue_id, [...(byQueue.get(p.queue_id) ?? []), p]);
  for (const [qid, list] of byQueue) {
    const anchor = queues.find((q) => q.id === qid)?.anchor ?? ([list[0].x, list[0].y] as PixelTuple);
    const sorted = [...list].sort((a, b) => a.user_id.localeCompare(b.user_id));
    sorted.forEach((p, i) => {
      // pornește din dreapta-jos, ca primul jucător să nu cadă peste eticheta / echipa din centru
      const angle = Math.PI / 4 + (2 * Math.PI * i) / sorted.length;
      out.set(p.user_id, [anchor[0] + radius * Math.cos(angle), anchor[1] + radius * Math.sin(angle)]);
    });
  }
  return out;
}
