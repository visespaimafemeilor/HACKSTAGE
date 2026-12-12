import { useCallback, useEffect, useMemo, useState } from 'react';
import { divIcon, type Map as LeafletMap } from 'leaflet';
import { Marker } from 'react-leaflet';
import FestivalMap from './FestivalMap';
import QueueLayer, { LEVEL_COLOR, LEVEL_LABEL } from './layers/QueueLayer';
import TeamLayer from './layers/TeamLayer';
import PoiLayer from './layers/PoiLayer';
import LayerToggle, { type Layers } from './components/LayerToggle';
import Sheet from './components/Sheet';
import Toast, { type ToastMsg } from './components/Toast';
import { useQueueDensity, useTeamMarkers } from './hooks';
import { queueAt } from './queueAt';
import { errorText } from './errors';
import { suggestAlternative } from './suggest';
import { mapInfo, pois, queues } from '../../data/festivals/nibiru';
import { api } from '../../services/api';
import { toLatLng, type PixelPoint } from '../../lib/mapCoords';
import type { Profile, Team } from '../../types';

const meIcon = divIcon({ html: '<div class="qu-me"></div>', className: 'qu-passthrough', iconSize: [0, 0] });

export default function MapScreen() {
  const [me, setMe] = useState<Profile | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tap, setTap] = useState<PixelPoint | null>(null);
  const [myPos, setMyPos] = useState<{ queue_id: string; x: number; y: number } | null>(null);
  const [joining, setJoining] = useState(false);
  const [myTeam, setMyTeam] = useState<Team | null>(null);
  const [layers, setLayers] = useState<Layers>({ queues: true, density: true, teams: true, pois: false });
  const [finding, setFinding] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [leaflet, setLeaflet] = useState<LeafletMap | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const say = useCallback((text: string, tone?: ToastMsg['tone']) => setToast({ id: Date.now(), text, tone }), []);

  useEffect(() => { api.getMe().then(setMe).catch(() => say('Nu am putut încărca profilul', 'error')); }, [say]);

  const { data: densityList } = useQueueDensity();
  const density = useMemo(() => new Map((densityList ?? []).map((d) => [d.queue_id, d])), [densityList]);
  const teamsAllowed = !!me && me.age_group !== '14_15'; // 14–15: fără hartă cu persoane
  const { data: teamMarkers, refresh: refreshMarkers } = useTeamMarkers(teamsAllowed);
  const selected = queues.find((q) => q.id === selectedId) ?? null;
  const selDensity = selected ? density.get(selected.id) : undefined;
  const suggestion = selected ? suggestAlternative(selected.id, queues, density) : null;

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

  const findTeam = async () => {
    setFinding(true);
    try {
      const team = await api.findTeam();
      if (!team) { say('Încă nu e nimeni compatibil, încearcă în câteva minute'); return; }
      setMyTeam(team);
      setTeamOpen(true);
      refreshMarkers();
    } catch (e) {
      say(errorText(e), 'error');
    } finally {
      setFinding(false);
    }
  };

  /** Sugestia Waze: centrează harta pe coada alternativă și îi deschide fișa (fără punct de tap). */
  const goTo = (queueId: string) => {
    const q = queues.find((x) => x.id === queueId);
    if (!q) return;
    leaflet?.flyTo(toLatLng(q.anchor), Math.max(leaflet.getZoom(), 0.5), { duration: 0.6 });
    setSelectedId(q.id);
    setTap(null);
  };

  return (
    <div className="app-screen">
      <FestivalMap map={mapInfo} onTap={onTap} onReady={setLeaflet}>
        {layers.pois && <PoiLayer pois={pois} />}
        <QueueLayer queues={queues} density={density} showOutlines={layers.queues} showDensity={layers.density} selectedId={selectedId} />
        {teamsAllowed && layers.teams && teamMarkers && <TeamLayer markers={teamMarkers} queues={queues} myTeamId={myTeam?.id ?? null} />}
        {myPos && <Marker position={toLatLng(myPos)} icon={meIcon} interactive={false} keyboard={false} />}
      </FestivalMap>

      <header className="safe-top safe-x pointer-events-none absolute inset-x-0 top-0 z-[1000]">
        <div className="pointer-events-auto m-3 flex items-center justify-between rounded-2xl bg-white/90 px-4 py-2 shadow backdrop-blur">
          <span className="text-lg font-extrabold text-brand-purple">QueueUp</span>
          <span className="text-xs text-gray-500">{me ? `${me.display_name} · ${me.age_group.replace('_plus', '+').replace('_', '–')}` : '…'}</span>
        </div>
        <div className="pointer-events-auto"><LayerToggle layers={layers} onChange={setLayers} teamsAllowed={teamsAllowed} /></div>
        {me && !teamsAllowed && (
          <div className="pointer-events-auto mx-3 mt-1 rounded-xl bg-brand-purple/95 px-4 py-2 text-center text-sm font-medium text-white shadow">
            Harta echipelor e disponibilă de la 16 ani
          </div>
        )}
      </header>

      {myPos && !selected && !teamOpen && (
        <div className="safe-bottom safe-x absolute inset-x-0 bottom-0 z-[1000] p-3">
          {myTeam ? (
            <button onClick={() => setTeamOpen(true)} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[17px] font-bold shadow-lg">
              <span className="h-4 w-4 rounded-full" style={{ background: myTeam.color }} /> {myTeam.name} · {myTeam.members.length} membri
            </button>
          ) : (
            <button onClick={findTeam} disabled={finding} className="h-14 w-full rounded-2xl bg-brand-purple text-[17px] font-bold text-white shadow-lg disabled:opacity-60">
              {finding ? 'Căutăm oameni din coada ta…' : 'Găsește echipă'}
            </button>
          )}
        </div>
      )}

      <Sheet open={teamOpen && !!myTeam} onClose={() => setTeamOpen(false)}>
        {myTeam && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="h-10 w-10 shrink-0 rounded-full" style={{ background: myTeam.color }} />
              <div>
                <h2 className="text-xl font-bold leading-tight">{myTeam.name}</h2>
                <p className="text-sm text-gray-500">{queues.find((q) => q.id === myTeam.queue_id)?.name}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {myTeam.members.map((m) => (
                <span key={m.user_id} className={`rounded-full px-3 py-1 text-sm ${m.user_id === me?.id ? 'bg-brand-purple text-white' : 'bg-gray-100'}`}>{m.display_name}</span>
              ))}
            </div>
            {myTeam.common_artists.length > 0 && (
              <p className="text-sm"><span className="font-semibold">Artiști comuni: </span>{myTeam.common_artists.slice(0, 5).join(', ')}</p>
            )}
          </div>
        )}
      </Sheet>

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
            {suggestion && (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <p className="flex-1 text-sm">
                  La <b>{suggestion.queue.name}</b> aștepți ~{suggestion.wait_min} min
                  <span className="text-emerald-700"> (−{suggestion.saves_min} min)</span>
                </p>
                <button onClick={() => goTo(suggestion.queue.id)} className="h-11 shrink-0 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white">Arată pe hartă</button>
              </div>
            )}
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
