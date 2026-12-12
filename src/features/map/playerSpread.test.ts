import { describe, expect, it } from 'vitest';
import type { Queue } from '../../data/schemas';
import type { PlayerMarker } from '../../types';
import { PLAYER_RING, spreadPlayers } from './playerSpread';

const queue = { id: 'q1', anchor: [100, 200] } as unknown as Queue;
const player = (id: string): PlayerMarker => ({ user_id: id, name: id, avatar_url: null, queue_id: 'q1', x: 100, y: 200, common: 0 });

describe('spreadPlayers', () => {
  it('pune jucătorii din aceeași coadă pe un cerc în jurul anchor-ului, nu în punctul exact', () => {
    const pos = spreadPlayers([player('b'), player('a'), player('c')], [queue]);
    for (const [x, y] of pos.values()) expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(PLAYER_RING);
    expect(new Set([...pos.values()].map((p) => p.join(','))).size).toBe(3);
  });

  it('e determinist: aceeași ordine pe orice telefon', () => {
    const a = spreadPlayers([player('b'), player('a')], [queue]);
    const b = spreadPlayers([player('a'), player('b')], [queue]);
    expect(a.get('a')).toEqual(b.get('a'));
  });
});
