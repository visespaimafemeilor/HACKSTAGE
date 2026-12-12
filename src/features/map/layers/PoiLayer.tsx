import { divIcon } from 'leaflet';
import { Marker } from 'react-leaflet';
import type { Poi, PoiCategory } from '../../../data/schemas';
import { toLatLng } from '../../../lib/mapCoords';

const STYLE: Record<PoiCategory, { bg: string; icon?: string }> = {
  stage: { bg: '#5B1466' }, experience: { bg: '#8E2A8F' }, sport: { bg: '#4A2A8F' }, music_spot: { bg: '#6D2E9E' },
  food: { bg: '#7B1F7E' }, bar: { bg: '#7B1F7E', icon: '🥤' }, shop: { bg: '#0050AA', icon: '🛒' },
  toilet: { bg: '#E2358E', icon: '🚻' }, tickets: { bg: '#E2358E', icon: '🎟️' }, checkin: { bg: '#E2358E', icon: '✔️' },
  locker: { bg: '#E2358E', icon: '🔒' }, first_aid: { bg: '#D7263D', icon: '✚' }, atm: { bg: '#1A1023', icon: '🏧' },
  info: { bg: '#E2358E', icon: 'ℹ️' },
};

/** POI-uri: codul (A, B, H…) în cerc, ca pe harta oficială; facilitățile cu iconiță. */
export default function PoiLayer({ pois }: { pois: Poi[] }) {
  return (
    <>
      {pois.filter((p) => p.pos).map((p) => {
        const s = STYLE[p.category];
        const label = p.code && !s.icon ? p.code : s.icon ?? p.code ?? '•';
        const small = p.code && p.code.length > 1 ? ' style="font-size:10px"' : '';
        const html = `<div class="qu-poi" style="background:${s.bg}" title="${p.name}"><span${small}>${label}</span></div>`;
        return <Marker key={p.id} position={toLatLng(p.pos!)} interactive={false} keyboard={false}
          icon={divIcon({ html, className: 'qu-passthrough', iconSize: [0, 0] })} />;
      })}
    </>
  );
}
