import { divIcon } from 'leaflet';
import { Marker } from 'react-leaflet';
import type { Queue } from '../../../data/schemas';
import { toLatLng } from '../../../lib/mapCoords';
import type { TeamMarker } from '../../../types';
import { spreadTeamMarkers } from '../teamSpread';

/** Centrele echipelor (nu oameni individuali): cerc în culoarea echipei cu numărul de membri. */
export default function TeamLayer({ markers, queues, myTeamId }: { markers: TeamMarker[]; queues: Queue[]; myTeamId: string | null }) {
  const pos = spreadTeamMarkers(markers, queues);
  return (
    <>
      {markers.map((m) => {
        const mine = m.team_id === myTeamId;
        const html = `<div class="qu-team${mine ? ' mine' : ''}" style="background:${m.color}" title="${m.name}">${m.size}</div>`;
        return (
          <Marker key={m.team_id} position={toLatLng(pos.get(m.team_id)!)} interactive={false} keyboard={false}
            zIndexOffset={mine ? 1000 : 500} icon={divIcon({ html, className: 'qu-passthrough', iconSize: [0, 0] })} />
        );
      })}
    </>
  );
}
