import { divIcon } from 'leaflet';
import { Marker } from 'react-leaflet';
import { toLatLng } from '../../../lib/mapCoords';
import type { MemberPosition } from '../../../types';

/** Numele vin de la utilizatori și ajung în HTML-ul markerului: le escapăm. */
function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * Colegii de echipă ca puncte individuale, cu numele deasupra (doar ei: serverul nu întoarce pe nimeni
 * altcineva, nici pe cei în ghost mode, iar pentru 14–15 nu întoarce nimic). Poziția mea o desenează MapScreen.
 */
export default function TeammateLayer({ members, color }: { members: MemberPosition[]; color: string }) {
  return (
    <>
      {members
        .filter((m) => !m.is_me)
        .map((m) => {
          const html =
            `<div class="qu-mate" style="--mate:${color}">` +
            `<span class="qu-mate-name">${escapeHtml(m.display_name)}</span><span class="qu-mate-dot"></span></div>`;
          return (
            <Marker key={m.user_id} position={toLatLng(m)} interactive={false} keyboard={false} zIndexOffset={900}
              icon={divIcon({ html, className: 'qu-passthrough', iconSize: [0, 0] })} />
          );
        })}
    </>
  );
}
