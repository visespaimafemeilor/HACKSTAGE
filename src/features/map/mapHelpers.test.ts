import { describe, expect, it } from 'vitest';
import type { Queue } from '../../data/schemas';
import type { TeamMarker } from '../../types';
import type { DensityView } from './density';
import { spreadTeamMarkers } from './teamSpread';
import { suggestAlternative } from './suggest';

const sq = (id: string, type: Queue['type'], x: number): Queue => ({
  id, name: id, type, polygon: [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]], anchor: [x + 5, 5], capacity: 20, service_rate_per_min: 1,
});
const queues = [sq('a', 'food', 0), sq('b', 'food', 100), sq('c', 'toilet', 200)];
const dens = (id: string, wait: number, level: DensityView['level']): [string, DensityView] => [id, { queue_id: id, count: wait, level, wait_min: wait }];

describe('spreadTeamMarkers', () => {
  // centrul echipei e în coada dată (x în interiorul poligonului ei)
  const m = (team_id: string, queue_id: string): TeamMarker => {
    const q = queues.find((qq) => qq.id === queue_id)!;
    return { team_id, name: team_id, color: '#000', x: q.polygon[0][0] + 1, y: 2, size: 3 };
  };
  it('o echipă singură rămâne în centrul ei', () => {
    expect(spreadTeamMarkers([m('t1', 'a')], queues).get('t1')).toEqual([1, 2]);
  });
  it('mai multe echipe în aceeași coadă: cerc determinist în jurul anchor-ului', () => {
    const r1 = spreadTeamMarkers([m('t2', 'a'), m('t1', 'a')], queues, 10);
    const r2 = spreadTeamMarkers([m('t1', 'a'), m('t2', 'a')], queues, 10);
    expect(r1).toEqual(r2);
    const [x1, y1] = r1.get('t1')!, [x2, y2] = r1.get('t2')!;
    expect(Math.hypot(x1 - 5, y1 - 5)).toBeCloseTo(10);
    expect(Math.hypot(x1 - x2, y1 - y2)).toBeCloseTo(20); // opuse
  });
});

describe('suggestAlternative', () => {
  it('sugerează coada de același tip mult mai rapidă', () => {
    const d = new Map([dens('a', 20, 'packed'), dens('b', 3, 'low'), dens('c', 0, 'low')]);
    expect(suggestAlternative('a', queues, d)?.queue.id).toBe('b');
  });
  it('nimic dacă nu e aglomerat sau diferența e mică', () => {
    expect(suggestAlternative('a', queues, new Map([dens('a', 5, 'medium'), dens('b', 1, 'low')]))).toBeNull();
    expect(suggestAlternative('a', queues, new Map([dens('a', 10, 'high'), dens('b', 8, 'high')]))).toBeNull();
  });
});
