import { describe, expect, it } from 'vitest';
import { toLatLng, toPixel } from './mapCoords';

describe('mapCoords', () => {
  it('toLatLng = [-y, x] și inversa', () => {
    expect(toLatLng({ x: 1240, y: 615 })).toEqual([-615, 1240]);
    expect(toPixel(toLatLng({ x: 12, y: 34 }))).toEqual({ x: 12, y: 34 });
    expect(toPixel({ lat: -10, lng: 3 })).toEqual({ x: 3, y: 10 });
  });
});
