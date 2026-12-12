import { divIcon } from 'leaflet';
import { Marker } from 'react-leaflet';
import type { Queue } from '../../../data/schemas';
import { toLatLng } from '../../../lib/mapCoords';
import type { PlayerMarker } from '../../../types';
import { spreadPlayers } from '../playerSpread';

const style =
  'width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:9999px;display:grid;place-items:center;' +
  'background:#fff;color:#1a1023;border:3px solid #E2358E;font:700 12px/1 system-ui;box-shadow:0 2px 6px rgba(0,0,0,.35)';

/** Jucători fără echipă: un cerc alb cu contur roz. Tap → fișa „Provoacă la 1 vs 1”. */
export default function PlayerLayer({ players, queues, onSelect }: {
  players: PlayerMarker[]; queues: Queue[]; onSelect: (p: PlayerMarker) => void;
}) {
  const pos = spreadPlayers(players, queues);
  return (
    <>
      {players.map((p) => (
        <Marker key={p.user_id} position={toLatLng(pos.get(p.user_id)!)} zIndexOffset={300}
          title={`Jucător ${p.alias}`} eventHandlers={{ click: () => onSelect(p) }}
          icon={divIcon({ html: `<div style="${style}" aria-label="Jucător ${p.alias}">1</div>`, className: '', iconSize: [0, 0] })} />
      ))}
    </>
  );
}
