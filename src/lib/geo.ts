import type { PixelTuple } from './mapCoords';

/**
 * Point-in-polygon prin ray casting. Punctul aflat pe o muchie (sau pe un vârf) contează ca ÎNĂUNTRU.
 * În client e doar pentru UX; decizia finală o ia serverul (join-queue), cu aceeași regulă.
 *
 * Varianta SQL echivalentă pentru backend (coordonate în pixeli, fără PostGIS):
 *   -- queues.polygon de tip `polygon` nativ Postgres; @> include și punctele de pe muchie
 *   select q.polygon @> point(p_x, p_y) from queues q where q.id = p_queue_id;
 * Cu PostGIS (geometrie fără SRID, tot în pixeli):
 *   select ST_Covers(q.geom, ST_MakePoint(p_x, p_y)) from queues q where q.id = p_queue_id;
 *   -- ST_Covers (nu ST_Contains), ca punctul de pe muchie să fie acceptat, la fel ca aici.
 */
export function pointInPolygon(pt: PixelTuple, poly: PixelTuple[]): boolean {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (onSegment(x, y, xi, yi, xj, yj)) return true;
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function onSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): boolean {
  const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const tol = 1e-9 * (Math.abs(bx - ax) + Math.abs(by - ay) + 1);
  if (Math.abs(cross) > tol) return false;
  return (
    px >= Math.min(ax, bx) - tol &&
    px <= Math.max(ax, bx) + tol &&
    py >= Math.min(ay, by) - tol &&
    py <= Math.max(ay, by) + tol
  );
}

/** Punct aleator (uniform) în interiorul poligonului, prin respingere pe bounding box. */
export function randomPointInPolygon(poly: PixelTuple[], rng: () => number): PixelTuple {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  for (let i = 0; i < 1000; i++) {
    const p: PixelTuple = [minX + rng() * (maxX - minX), minY + rng() * (maxY - minY)];
    if (pointInPolygon(p, poly)) return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
  }
  return poly[0]; // vârf = pe muchie = înăuntru
}

export function centroid(points: PixelTuple[]): PixelTuple {
  const n = points.length || 1;
  return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
}
