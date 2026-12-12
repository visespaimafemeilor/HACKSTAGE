import { divIcon } from 'leaflet';
import { Marker } from 'react-leaflet';
import type { Poi, PoiCategory } from '../../../data/schemas';
import { toLatLng } from '../../../lib/mapCoords';
import { iconSvg, type IconName } from '../../../components/icons';

// Facilitățile au iconiță SVG sau o abreviere scurtă; restul afișează codul de pe harta oficială (A, B, H…).
type PoiMark = { bg: string; icon?: IconName; text?: string };
const STYLE: Record<PoiCategory, PoiMark> = {
  stage: { bg: '#5B1466' }, experience: { bg: '#8E2A8F' }, sport: { bg: '#4A2A8F' }, music_spot: { bg: '#6D2E9E' },
  food: { bg: '#7B1F7E' }, bar: { bg: '#7B1F7E', icon: 'cup' }, shop: { bg: '#0050AA', icon: 'bag' },
  toilet: { bg: '#E2358E', text: 'WC' }, tickets: { bg: '#E2358E', icon: 'ticket' }, checkin: { bg: '#E2358E', icon: 'check' },
  locker: { bg: '#E2358E', icon: 'lock' }, first_aid: { bg: '#D7263D', text: '+' }, atm: { bg: '#1A1023', text: '€' },
  info: { bg: '#E2358E', text: 'i' },
};

const escapeHtml = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** POI-uri: codul (A, B, H…) în cerc, ca pe harta oficială; facilitățile cu iconiță. */
export default function PoiLayer({ pois }: { pois: Poi[] }) {
  return (
    <>
      {pois.filter((p) => p.pos).map((p) => {
        const s = STYLE[p.category];
        const inner = s.icon ? iconSvg(s.icon, 12) : escapeHtml(s.text ?? p.code ?? '•');
        const label = s.text ?? p.code ?? '';
        const small = !s.icon && label.length > 1 ? ' style="font-size:10px"' : '';
        const html = `<div class="qu-poi" style="background:${s.bg}" title="${escapeHtml(p.name)}"><span${small}>${inner}</span></div>`;
        return <Marker key={p.id} position={toLatLng(p.pos!)} interactive={false} keyboard={false}
          icon={divIcon({ html, className: 'qu-passthrough', iconSize: [0, 0] })} />;
      })}
    </>
  );
}
