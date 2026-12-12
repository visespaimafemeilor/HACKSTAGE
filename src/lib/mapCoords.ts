/**
 * SINGURUL loc din aplicație care convertește între pixelii imaginii hărții și coordonatele Leaflet.
 *
 * Pixeli (contract): origine stânga-sus, x spre dreapta, y în jos, ex. {"queueId":"poarta-2","x":1240,"y":615}.
 * Leaflet CRS.Simple: lat crește în sus, deci lat = -y, lng = x.
 */
import type { LatLngBoundsExpression, LatLngTuple } from 'leaflet';

export type PixelPoint = { x: number; y: number };
export type PixelTuple = [number, number];

export function toLatLng(p: PixelPoint | PixelTuple): LatLngTuple {
  const [x, y] = Array.isArray(p) ? p : [p.x, p.y];
  return [-y, x];
}

export function toPixel(ll: { lat: number; lng: number } | LatLngTuple): PixelPoint {
  const [lat, lng] = Array.isArray(ll) ? ll : [ll.lat, ll.lng];
  return { x: lng, y: -lat };
}

/** Limitele imaginii (0,0)-(width,height) în coordonate Leaflet. */
export function imageBounds(width: number, height: number): LatLngBoundsExpression {
  return [toLatLng([0, height]), toLatLng([width, 0])];
}

export function polygonToLatLngs(poly: PixelTuple[]): LatLngTuple[] {
  return poly.map(toLatLng);
}
