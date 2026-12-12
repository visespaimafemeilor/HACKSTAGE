import { divIcon } from 'leaflet';
import { Marker, Polygon } from 'react-leaflet';
import type { Queue } from '../../../data/schemas';
import { polygonToLatLngs, toLatLng } from '../../../lib/mapCoords';
import type { DensityLevel, QueueDensity } from '../../../types';

export const LEVEL_COLOR: Record<DensityLevel, string> = {
  low: '#22c55e', medium: '#eab308', high: '#f97316', packed: '#ef4444',
};
export const LEVEL_LABEL: Record<DensityLevel, string> = {
  low: 'liber', medium: 'moderat', high: 'aglomerat', packed: 'foarte aglomerat',
};

type Props = {
  queues: Queue[];
  density: Map<string, QueueDensity>;
  showOutlines: boolean;
  showDensity: boolean;
  selectedId: string | null;
};

/** Stratul „Cozi" (contururi) + „Aglomerare" (culoare după level + badge „~7 min" la anchor). */
export default function QueueLayer({ queues, density, showOutlines, showDensity, selectedId }: Props) {
  return (
    <>
      {queues.map((q) => {
        const d = density.get(q.id);
        const colored = showDensity && d;
        if (!showOutlines && !colored && q.id !== selectedId) return null;
        const color = colored ? LEVEL_COLOR[d.level] : '#7B1F7E';
        const selected = q.id === selectedId;
        return (
          <Polygon key={q.id} positions={polygonToLatLngs(q.polygon)} interactive={false}
            pathOptions={{
              color: selected ? '#1A1023' : color,
              weight: selected ? 3 : 1.5,
              fillColor: color,
              fillOpacity: colored ? 0.45 : 0.15,
            }} />
        );
      })}
      {showDensity && queues.map((q) => {
        const d = density.get(q.id);
        if (!d) return null;
        const html = `<span class="qu-badge" style="background:${LEVEL_COLOR[d.level]}">~${d.wait_min} min</span>`;
        // badge deasupra poligonului, ca să nu acopere zona de tap
        const top = Math.min(...q.polygon.map((p) => p[1]));
        return <Marker key={`b-${q.id}`} position={toLatLng([q.anchor[0], top])} interactive={false} keyboard={false}
          icon={divIcon({ html, className: 'qu-passthrough', iconSize: [0, 0] })} />;
      })}
    </>
  );
}
