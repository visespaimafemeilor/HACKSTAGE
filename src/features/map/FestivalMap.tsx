import { useEffect, type ReactNode } from 'react';
import 'leaflet/dist/leaflet.css';
import { CRS, type LatLngBoundsExpression, latLngBounds } from 'leaflet';
import { ImageOverlay, MapContainer, useMap, useMapEvents } from 'react-leaflet';
import type { LeafletMouseEvent, Map as LeafletMap } from 'leaflet';
import { imageBounds, toPixel, type PixelPoint } from '../../lib/mapCoords';
import type { MapInfo } from '../../data/schemas';

type Props = {
  map: MapInfo;
  onTap?: (p: PixelPoint) => void;
  onMove?: (p: PixelPoint) => void;
  onReady?: (m: LeafletMap) => void;
  children?: ReactNode;
};

/** Harta de bază: CRS.Simple + imaginea oficială, limitată la marginile imaginii. */
export default function FestivalMap({ map, onTap, onMove, onReady, children }: Props) {
  const bounds = imageBounds(map.width, map.height);
  return (
    <MapContainer
      crs={CRS.Simple}
      bounds={bounds}
      maxBounds={bounds}
      maxBoundsViscosity={1}
      zoomSnap={0.25}
      zoomDelta={0.5}
      minZoom={-3}
      maxZoom={2}
      preferCanvas
      attributionControl={false}
      zoomControl={false}
      doubleClickZoom
      className="h-full w-full"
    >
      <ImageOverlay url={map.image} bounds={bounds} />
      <FitToScreen bounds={bounds} onReady={onReady} />
      <PixelEvents onTap={onTap} onMove={onMove} />
      {children}
    </MapContainer>
  );
}

/** minZoom = zoom-ul la care toată harta încape pe ecran; recalculat la resize/rotire. */
function FitToScreen({ bounds, onReady }: { bounds: LatLngBoundsExpression; onReady?: (m: LeafletMap) => void }) {
  const m = useMap();
  useEffect(() => {
    const b = latLngBounds(bounds as never);
    const fit = () => {
      m.invalidateSize();
      const z = m.getBoundsZoom(b, false);
      m.setMinZoom(z);
      if (m.getZoom() < z) m.setZoom(z);
    };
    fit();
    // Start: harta umple ecranul (cover), centrată; utilizatorul poate micșora până vede tot.
    m.setView(b.getCenter(), m.getBoundsZoom(b, true), { animate: false });
    onReady?.(m);
    if (import.meta.env.DEV) (window as unknown as { __qmap: LeafletMap }).__qmap = m; // debugging/QA
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m]);
  return null;
}

function PixelEvents({ onTap, onMove }: { onTap?: (p: PixelPoint) => void; onMove?: (p: PixelPoint) => void }) {
  useMapEvents({
    click: (e: LeafletMouseEvent) => onTap?.(toPixel(e.latlng)),
    mousemove: (e: LeafletMouseEvent) => onMove?.(toPixel(e.latlng)),
  });
  return null;
}
