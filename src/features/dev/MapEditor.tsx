/**
 * /dev/map-editor — doar în development (import.meta.env.DEV).
 * Mod Coadă: click = vârf nou, Enter = închide poligonul, încă un click = anchor, apoi completezi câmpurile și „Copiază JSON".
 * Mod POI: click = poziția, completezi câmpurile și „Copiază JSON".
 * Backspace = șterge ultimul vârf, Escape = o iei de la capăt.
 */
import { useEffect, useMemo, useState } from 'react';
import { CircleMarker, Polygon, Polyline } from 'react-leaflet';
import FestivalMap from '../map/FestivalMap';
import { mapInfo, pois, queues } from '../../data/festivals/nibiru';
import { PoiCategorySchema, QueueTypeSchema } from '../../data/schemas';
import { pointInPolygon } from '../../lib/geo';
import { polygonToLatLngs, toLatLng, type PixelPoint, type PixelTuple } from '../../lib/mapCoords';

type Mode = 'queue' | 'poi';
type Phase = 'vertices' | 'anchor' | 'form';

const r = (n: number) => Math.round(n);

export default function MapEditor() {
  const [mode, setMode] = useState<Mode>('queue');
  const [phase, setPhase] = useState<Phase>('vertices');
  const [verts, setVerts] = useState<PixelTuple[]>([]);
  const [anchor, setAnchor] = useState<PixelTuple | null>(null);
  const [poiPos, setPoiPos] = useState<PixelTuple | null>(null);
  const [cursor, setCursor] = useState<PixelPoint | null>(null);
  const [showExisting, setShowExisting] = useState(true);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState({ id: '', name: '', type: 'food', capacity: 30, service_rate_per_min: 2 });
  const [p, setP] = useState({ id: '', code: '', name: '', category: 'experience' });

  const reset = () => { setVerts([]); setAnchor(null); setPhase('vertices'); setPoiPos(null); setMsg(''); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
      if (mode !== 'queue') return;
      if (e.key === 'Enter' && phase === 'vertices') {
        if (verts.length < 3) return setMsg('Ai nevoie de minimum 3 vârfuri.');
        setPhase('anchor');
        setMsg('Poligon închis. Click în interior pentru anchor.');
      } else if (e.key === 'Backspace' && phase === 'vertices') {
        setVerts((v) => v.slice(0, -1));
      } else if (e.key === 'Escape') reset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, phase, verts.length]);

  const onTap = (pt: PixelPoint) => {
    const t: PixelTuple = [r(pt.x), r(pt.y)];
    if (t[0] < 0 || t[1] < 0 || t[0] > mapInfo.width || t[1] > mapInfo.height) return setMsg('Punct în afara imaginii.');
    if (mode === 'poi') { setPoiPos(t); return; }
    if (phase === 'vertices') setVerts((v) => [...v, t]);
    else if (phase === 'anchor') {
      if (!pointInPolygon(t, verts)) return setMsg('Anchor-ul trebuie să fie în interiorul poligonului.');
      setAnchor(t); setPhase('form'); setMsg('');
    }
  };

  const json = useMemo(() => {
    if (mode === 'queue') {
      if (phase !== 'form' || !anchor) return '';
      return JSON.stringify({ id: q.id, name: q.name, type: q.type, polygon: verts, anchor,
        capacity: Number(q.capacity), service_rate_per_min: Number(q.service_rate_per_min) });
    }
    if (!poiPos) return '';
    return JSON.stringify({ id: p.id, code: p.code || null, name: p.name, category: p.category, pos: poiPos });
  }, [mode, phase, anchor, verts, q, p, poiPos]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(json); }
    catch {
      const ta = document.createElement('textarea'); ta.value = json; document.body.appendChild(ta);
      ta.select(); document.execCommand('copy'); ta.remove();
    }
    setMsg('Copiat! Lipește în queues.json / pois.json, apoi rulează npm run validate:data.');
  };

  const field = 'w-full rounded border border-line bg-bg px-2 py-1 text-white';
  return (
    <div className="fixed inset-0 z-[2000] flex bg-bg text-white">
      <div className="relative flex-1" style={{ cursor: 'crosshair' }}>
        <FestivalMap map={mapInfo} onTap={onTap} onMove={setCursor}>
          {showExisting && queues.map((x) => (
            <Polygon key={x.id} positions={polygonToLatLngs(x.polygon)} interactive={false}
              pathOptions={{ color: '#2563eb', weight: 1, fillOpacity: 0.12 }} />
          ))}
          {showExisting && pois.filter((x) => x.pos).map((x) => (
            <CircleMarker key={x.id} center={toLatLng(x.pos!)} radius={4} interactive={false}
              pathOptions={{ color: '#ea580c', weight: 2, fillOpacity: 0.6 }} />
          ))}
          {mode === 'queue' && verts.length > 0 && (phase === 'vertices'
            ? <Polyline positions={polygonToLatLngs(verts)} pathOptions={{ color: '#dc2626', weight: 2, dashArray: '4 4' }} />
            : <Polygon positions={polygonToLatLngs(verts)} pathOptions={{ color: '#dc2626', weight: 2, fillOpacity: 0.3 }} />)}
          {mode === 'queue' && verts.map((v, i) => (
            <CircleMarker key={i} center={toLatLng(v)} radius={3} pathOptions={{ color: '#dc2626', fillOpacity: 1 }} />
          ))}
          {anchor && mode === 'queue' && <CircleMarker center={toLatLng(anchor)} radius={6} pathOptions={{ color: '#111', fillColor: '#facc15', fillOpacity: 1 }} />}
          {poiPos && mode === 'poi' && <CircleMarker center={toLatLng(poiPos)} radius={7} pathOptions={{ color: '#111', fillColor: '#E2358E', fillOpacity: 1 }} />}
        </FestivalMap>
        <div className="pointer-events-none absolute left-2 top-2 z-[1000] rounded bg-black/70 px-2 py-1 font-mono text-xs text-white">
          {cursor ? `x ${r(cursor.x)}  y ${r(cursor.y)}` : '—'}
        </div>
      </div>

      <aside className="w-80 space-y-3 overflow-y-auto border-l border-line bg-surface p-3 text-sm">
        <h1 className="text-base font-bold">Map editor (dev)</h1>
        <div className="flex gap-2">
          {(['queue', 'poi'] as Mode[]).map((m) => (
            <button key={m} onClick={() => { setMode(m); reset(); }}
              className={`flex-1 rounded px-2 py-2 font-semibold ${mode === m ? 'bg-accent text-white' : 'bg-surface-2'}`}>
              {m === 'queue' ? 'Coadă' : 'POI'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showExisting} onChange={(e) => setShowExisting(e.target.checked)} /> arată datele existente
        </label>

        {mode === 'queue' ? (
          <>
            <p className="rounded bg-surface-2 p-2 text-xs">
              {phase === 'vertices' && `1) Click pentru vârfuri (${verts.length}). Enter închide, Backspace șterge ultimul.`}
              {phase === 'anchor' && '2) Click în interiorul poligonului pentru anchor.'}
              {phase === 'form' && '3) Completează câmpurile și copiază JSON-ul.'}
            </p>
            <input className={field} placeholder="id (slug, ex. pizza-vibe)" value={q.id} onChange={(e) => setQ({ ...q, id: e.target.value })} />
            <input className={field} placeholder="name" value={q.name} onChange={(e) => setQ({ ...q, name: e.target.value })} />
            <select className={field} value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}>
              {QueueTypeSchema.options.map((t) => <option key={t}>{t}</option>)}
            </select>
            <label className="block">capacity
              <input className={field} type="number" value={q.capacity} onChange={(e) => setQ({ ...q, capacity: Number(e.target.value) })} />
            </label>
            <label className="block">service_rate_per_min
              <input className={field} type="number" step="0.1" value={q.service_rate_per_min} onChange={(e) => setQ({ ...q, service_rate_per_min: Number(e.target.value) })} />
            </label>
          </>
        ) : (
          <>
            <p className="rounded bg-surface-2 p-2 text-xs">Click pe hartă pentru poziție, apoi completează câmpurile.</p>
            <input className={field} placeholder="id (slug)" value={p.id} onChange={(e) => setP({ ...p, id: e.target.value })} />
            <input className={field} placeholder="code (A, B, 12… sau gol)" value={p.code} onChange={(e) => setP({ ...p, code: e.target.value })} />
            <input className={field} placeholder="name" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
            <select className={field} value={p.category} onChange={(e) => setP({ ...p, category: e.target.value })}>
              {PoiCategorySchema.options.map((t) => <option key={t}>{t}</option>)}
            </select>
          </>
        )}

        <div className="flex gap-2">
          <button className="flex-1 rounded bg-accent px-2 py-2 font-semibold text-white disabled:opacity-40" disabled={!json} onClick={copy}>Copiază JSON</button>
          <button className="rounded bg-surface-2 px-3 py-2" onClick={reset}>Reset</button>
        </div>
        {msg && <p className="text-xs text-accent-2">{msg}</p>}
        {json && <pre className="whitespace-pre-wrap break-all rounded bg-gray-900 p-2 text-[11px] text-green-300">{json}</pre>}
      </aside>
    </div>
  );
}
