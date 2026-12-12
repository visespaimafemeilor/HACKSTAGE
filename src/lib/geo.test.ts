import { describe, expect, it } from 'vitest';
import { pointInPolygon, randomPointInPolygon } from './geo';
import { mulberry32 } from './rng';
import type { PixelTuple } from './mapCoords';

const square: PixelTuple[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
// L concav: lipsește colțul dreapta-sus (5..10, 0..5)
const lShape: PixelTuple[] = [[0, 0], [5, 0], [5, 5], [10, 5], [10, 10], [0, 10]];

describe('pointInPolygon', () => {
  it('pătrat: înăuntru / în afară', () => {
    expect(pointInPolygon([5, 5], square)).toBe(true);
    expect(pointInPolygon([15, 5], square)).toBe(false);
    expect(pointInPolygon([-1, -1], square)).toBe(false);
  });

  it('poligon concav în L', () => {
    expect(pointInPolygon([2, 2], lShape)).toBe(true);
    expect(pointInPolygon([8, 8], lShape)).toBe(true);
    expect(pointInPolygon([8, 2], lShape)).toBe(false); // în "golul" L-ului
  });

  it('punct pe muchie sau pe vârf = înăuntru', () => {
    expect(pointInPolygon([10, 5], square)).toBe(true);
    expect(pointInPolygon([5, 0], square)).toBe(true);
    expect(pointInPolygon([0, 0], square)).toBe(true);
    expect(pointInPolygon([7, 5], lShape)).toBe(true); // muchia interioară a L-ului
    expect(pointInPolygon([5, 3], lShape)).toBe(true);
  });

  it('punct în afară, pe prelungirea unei muchii', () => {
    expect(pointInPolygon([12, 10], square)).toBe(false);
    expect(pointInPolygon([5, -0.001], square)).toBe(false);
  });
});

describe('randomPointInPolygon', () => {
  it('dă mereu puncte în poligon și e determinist', () => {
    const a = mulberry32(42), b = mulberry32(42);
    for (let i = 0; i < 200; i++) {
      const p = randomPointInPolygon(lShape, a);
      expect(pointInPolygon(p, lShape)).toBe(true);
      expect(randomPointInPolygon(lShape, b)).toEqual(p);
    }
  });
});
