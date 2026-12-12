import { useCallback, useEffect, useMemo, useState } from 'react';
import { divIcon } from 'leaflet';
import { Marker } from 'react-leaflet';
import FestivalMap from './FestivalMap';
import QueueLayer, { LEVEL_COLOR, LEVEL_LABEL } from './layers/QueueLayer';
import Sheet from './components/Sheet';
import Toast, { type ToastMsg } from './components/Toast';
import { useQueueDensity } from './hooks';
import { queueAt } from './queueAt';
import { errorText } from './errors';
import { mapInfo, queues } from '../../data/festivals/nibiru';
import { api } from '../../services/api';
import { toLatLng, type PixelPoint } from '../../lib/mapCoords';
import type { Profile } from '../../types';

const meIcon = divIcon({ html: '<div class="qu-me"></div>', className: 'qu-passthrough', iconSize: [0, 0] });

export default function MapScreen() {
  const [me, setMe] = useState<Profile | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tap, setTap] = useState<PixelPoint | null>(null);
  const [myPos, setMyPos] = useState<{ queue_id: string; x: number; y: number } | null>(null);
  const [joining, setJoining] = useState(false);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const say = useCallback((text: string, tone?: ToastMsg['tone']) => setToast({ id: Date.now(), text, tone }), []);

  useEffect(() => { api.getMe().then(setMe).catch(() => say('Nu am putut încărca profilul', 'error')); }, [say]);

  const { data: densityList } = useQueueDensity();
  const density = useMemo(() => new Map((densityList ?? []).map((d) => [d.queue_id, d])), [densityList]);
  const selected = queues.find((q) => q.id === selectedId) ?? null;
  const selDensity = selected ? density.get(selected.id) : undefined;

  const onTap = (p: PixelPoint) => {
    const q = queueAt(p, queues);
    if (!q) { say('Alege o coadă de pe hartă'); return; } // markerul NU se mută
    setSelectedId(q.id);
    setTap(p);
  };

  const join = async () => {
    if (!selected || !tap) return;
    setJoining(true);
    try {
      await api.joinQueue({ queueId: selected.id, x: Math.round(tap.x), y: Math.round(tap.y) });
      setMyPos({ queue_id: selected.id, x: tap.x, y: tap.y }); // doar după {ok:true}
      say(`Ești la coadă: ${selected.name}`, 'success');
      setSelectedId(null);
    } catch (e) {
      say(errorText(e), 'error');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="app-screen">
      <FestivalMap map={mapInfo} onTap={onTap}>
        <QueueLayer queues={queues} density={density} showOutlines showDensity selectedId={selectedId} />
        {myPos && <Marker position={toLatLng(myPos)} icon={meIcon} interactive={false} keyboard={false} />}
      </FestivalMap>

      <header className="safe-top safe-x pointer-events-none absolute inset-x-0 top-0 z-[1000]">
        <div className="pointer-events-auto m-3 flex items-center justify-between rounded-2xl bg-white/90 px-4 py-2 shadow backdrop-blur">
          <span className="text-lg font-extrabold text-brand-purple">QueueUp</span>
          <span className="text-xs text-gray-500">{me ? `${me.display_name} · ${me.age_group.replace('_plus', '+').replace('_', '–')}` : '…'}</span>
        </div>
      </header>

      <Toast msg={toast} onDone={() => setToast(null)} />

      <Sheet open={!!selected} onClose={() => setSelectedId(null)}>
        {selected && (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-xl font-bold leading-tight">{selected.name}</h2>
              {selDensity && (
                <span className="shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-white" style={{ background: LEVEL_COLOR[selDensity.level] }}>
                  {LEVEL_LABEL[selDensity.level]}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-xl bg-gray-50 p-3"><div className="text-2xl font-bold">{selDensity?.count ?? '—'}</div><div className="text-xs text-gray-500">oameni la coadă</div></div>
              <div className="rounded-xl bg-gray-50 p-3"><div className="text-2xl font-bold">~{selDensity?.wait_min ?? '—'} min</div><div className="text-xs text-gray-500">timp estimat</div></div>
            </div>
            {tap ? (
              <button onClick={join} disabled={joining}
                className="h-12 w-full rounded-xl bg-brand-pink text-[17px] font-bold text-white disabled:opacity-60">
                {joining ? 'Se trimite…' : myPos?.queue_id === selected.id ? 'Mută-mă aici' : 'Sunt aici'}
              </button>
            ) : (
              <p className="rounded-xl bg-gray-50 p-3 text-center text-sm text-gray-600">Când ajungi acolo, atinge coada pe hartă și apasă „Sunt aici”.</p>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
