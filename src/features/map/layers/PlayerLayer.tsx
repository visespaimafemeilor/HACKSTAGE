import { divIcon } from 'leaflet';
import { Marker } from 'react-leaflet';
import type { Queue } from '../../../data/schemas';
import { toLatLng } from '../../../lib/mapCoords';
import type { PlayerMarker } from '../../../types';
import { escapeHtml, safeImageUrl } from '../htmlSafe';
import { spreadPlayers } from '../playerSpread';

const ring =
  'width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:9999px;overflow:hidden;display:grid;place-items:center;' +
  'border:3px solid #E2358E;box-shadow:0 2px 6px rgba(0,0,0,.35);';
const initial = 'background:linear-gradient(135deg,#E2358E,#7c3aed);color:#fff;font:800 13px/1 system-ui;';

/**
 * Markerul unui jucător solo: poza lui într-un cerc cu contur roz, sau inițiala dacă n-are poză.
 * Numele și URL-ul vin de la alți utilizatori și ajung în HTML: le escapăm, iar URL-ul trebuie să fie o imagine.
 */
function playerHtml(p: PlayerMarker): string {
  const label = escapeHtml(p.name);
  const url = safeImageUrl(p.avatar_url);
  if (url) {
    return `<div style="${ring}background:#fff" aria-label="${label}"><img src="${escapeHtml(url)}" alt="" style="width:100%;height:100%;object-fit:cover"></div>`;
  }
  return `<div style="${ring}${initial}" aria-label="${label}">${escapeHtml(p.name.trim().slice(0, 1).toUpperCase() || '?')}</div>`;
}

/** Jucători fără echipă, cu poza sau inițiala lor. Tap → fișa „Provoacă la 1 vs 1”. */
export default function PlayerLayer({ players, queues, onSelect }: {
  players: PlayerMarker[]; queues: Queue[]; onSelect: (p: PlayerMarker) => void;
}) {
  const pos = spreadPlayers(players, queues);
  return (
    <>
      {players.map((p) => (
        <Marker key={p.user_id} position={toLatLng(pos.get(p.user_id)!)} zIndexOffset={300}
          title={p.name} eventHandlers={{ click: () => onSelect(p) }}
          icon={divIcon({ html: playerHtml(p), className: '', iconSize: [0, 0] })} />
      ))}
    </>
  );
}
