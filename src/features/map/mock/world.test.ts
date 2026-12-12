import { describe, expect, it } from 'vitest';
import { queues, artists } from '../../../data/festivals/nibiru';
import { pointInPolygon } from '../../../lib/geo';
import { commonArtists, densityFor, generateWorld, jaccard } from './world';

const names = artists.map((a) => a.name);

describe('generateWorld', () => {
  const w = generateWorld(queues, names);
  it('e determinist', () => {
    expect(generateWorld(queues, names)).toEqual(w);
  });
  it('40–60 boți, fiecare în poligonul cozii lui, cu 3–10 artiști', () => {
    expect(w.bots.length).toBeGreaterThanOrEqual(40);
    expect(w.bots.length).toBeLessThanOrEqual(60);
    for (const b of w.bots) {
      const q = queues.find((qq) => qq.id === b.queue_id)!;
      expect(pointInPolygon([b.x, b.y], q.polygon)).toBe(true);
      expect(b.artists.length).toBeGreaterThanOrEqual(3);
      expect(b.artists.length).toBeLessThanOrEqual(10);
    }
  });
  it('grupe ~15/30/55 %', () => {
    const share = (g: string) => w.bots.filter((b) => b.age_group === g).length / w.bots.length;
    expect(share('14_15')).toBeCloseTo(0.15, 1);
    expect(share('16_17')).toBeCloseTo(0.3, 1);
    expect(share('18_plus')).toBeCloseTo(0.55, 1);
  });
  it('4–6 echipe, fiecare din aceeași coadă și aceeași grupă', () => {
    expect(w.teams.length).toBeGreaterThanOrEqual(4);
    expect(w.teams.length).toBeLessThanOrEqual(6);
    for (const t of w.teams) {
      for (const id of t.member_ids) {
        const b = w.bots.find((bb) => bb.id === id)!;
        expect(b.queue_id).toBe(t.queue_id);
        expect(b.age_group).toBe(t.age_group);
      }
    }
  });
});

describe('densityFor', () => {
  it('e pură: același tick → aceleași numere; se schimbă în timp', () => {
    const q = queues[0];
    expect(densityFor(q, 3, 1000)).toEqual(densityFor(q, 3, 1000));
    const values = new Set(Array.from({ length: 30 }, (_, t) => densityFor(q, 3, t).count));
    expect(values.size).toBeGreaterThan(5);
  });
});

describe('jaccard + commonArtists (exemplul din plan §4)', () => {
  const ana = ['Ian', 'Bogdan DLP', 'Travis Scott', 'Azteca', 'Nane'];
  it('Radu 0.50, Mara 0.33, Dan 0', () => {
    expect(jaccard(ana, ['Ian', 'Nane', 'Azteca', 'Oscar'])).toBeCloseTo(0.5);
    expect(jaccard(ana, ['Travis Scott', 'Playboi Carti', 'Ian'])).toBeCloseTo(1 / 3);
    expect(jaccard(ana, ['Satra B.E.N.Z.', 'Oscar'])).toBe(0);
  });
  it('artiștii comuni = cei avuți de ≥ 2 membri', () => {
    const c = commonArtists([ana, ['Ian', 'Nane', 'Azteca', 'Oscar'], ['Travis Scott', 'Playboi Carti', 'Ian'], ['Satra B.E.N.Z.', 'Oscar']]);
    expect(new Set(c)).toEqual(new Set(['Ian', 'Nane', 'Azteca', 'Travis Scott', 'Oscar']));
  });
});
