import { useCallback, useEffect, useMemo, useState } from 'react';
import { divIcon, type DragEndEvent, type Map as LeafletMap, type Marker as LeafletMarker } from 'leaflet';
import { Marker } from 'react-leaflet';
import { useNavigate } from 'react-router-dom';
import FestivalMap from './FestivalMap';
import QueueLayer, { LEVEL_COLOR, LEVEL_LABEL } from './layers/QueueLayer';
import TeamLayer from './layers/TeamLayer';
import PlayerLayer from './layers/PlayerLayer';
import TeammateLayer from './layers/TeammateLayer';
import PoiLayer from './layers/PoiLayer';
import LayerToggle, { type Layers } from './components/LayerToggle';
import Sheet from './components/Sheet';
import Toast, { type ToastMsg } from './components/Toast';
import { usePlayerMarkers, useQueueDensity, useTeamMarkers, useTeammatePositions } from './hooks';
import { queueAt } from './queueAt';
import { errorText } from './errors';
import { suggestAlternative } from './suggest';
import { toDensityView, type DensityView } from './density';
import { festival, mapInfo, pois, queues } from '../../data/festivals/nibiru';
import { api } from '../../services/api';
import { toLatLng, toPixel, type PixelPoint } from '../../lib/mapCoords';
import { useSession } from '../user/session';
import { Button } from '../../components/ui';
import { ThemeToggle } from '../../components/ThemeProvider';
import type { PlayerMarker, Team } from '../../types';
import { startSoloBattle } from '../battle/currentBattle';
import { Avatar } from '../user/Avatar';

// Punctul „tu” se trage cu degetul (fără GPS): zonă de atingere de 44px, portocaliu cât timp nu ești la o coadă.
const meIcon = divIcon({ html: '<div class="qu-me"></div>', className: 'qu-me-drag', iconSize: [44, 44], iconAnchor: [22, 22] });
const draftIcon = divIcon({ html: '<div class="qu-me"></div>', className: 'qu-me-drag draft', iconSize: [44, 44], iconAnchor: [22, 22] });
const AGE_LABEL = { '14_15': '14–15', '16_17': '16–17', '18_plus': '18+' } as const;

/**
 * Ecranul hartă (FE-05/06). Stă în AppShell: ocupă tot ecranul de deasupra barei de jos.
 * Fără GPS: îți tragi punctul pe hartă (sau dai tap pe o coadă și „Sunt aici”). Poziția se salvează doar
 * în interiorul unei cozi (join_queue verifică poligonul); lăsat în afară, punctul revine unde era.
 */
export default function MapScreen() {
  const { profile: me } = useSession();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tap, setTap] = useState<PixelPoint | null>(null);
  const [movedPos, setMyPos] = useState<{ queue_id: string; x: number; y: number } | null>(null);
  // punctul de start, înainte să fii la vreo coadă: centrul hărții
  const [draft, setDraft] = useState<PixelPoint>({ x: mapInfo.width / 2, y: mapInfo.height / 2 });
  const [joining, setJoining] = useState(false);
  const [myTeam, setMyTeam] = useState<Team | null>(null);
  const [layers, setLayers] = useState<Layers>({ queues: true, density: true, teams: true, players: true, pois: false });
  const [player, setPlayer] = useState<PlayerMarker | null>(null);
  const [challenging, setChallenging] = useState(false);
  const navigate = useNavigate();
  const [finding, setFinding] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [leaflet, setLeaflet] = useState<LeafletMap | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const say = useCallback((text: string, tone?: ToastMsg['tone']) => setToast({ id: Date.now(), text, tone }), []);

  const otherFestival = !!me && me.festival_id !== festival.id;
  const teamsAllowed = !!me && me.age_group !== '14_15' && !otherFestival; // 14–15: fără hartă cu persoane

  useEffect(() => { api.getMyTeam().then(setMyTeam).catch(() => {}); }, []);

  const { data: densityList } = useQueueDensity();
  const density = useMemo(() => {
    const m = new Map<string, DensityView>();
    for (const d of densityList ?? []) {
      const q = queues.find((x) => x.id === d.queue_id);
      if (q) m.set(d.queue_id, toDensityView(d, q));
    }
    return m;
  }, [densityList]);
  const { data: teamMarkers, refresh: refreshMarkers } = useTeamMarkers(teamsAllowed);
  const { data: playerMarkers } = usePlayerMarkers(teamsAllowed);
  const { data: positions, refresh: refreshPositions } = useTeammatePositions(teamsAllowed);

  // după un refresh al paginii, punctul tău vine de la server până îl muți tu
  const savedMe = positions?.find((m) => m.is_me);
  const myPos = movedPos ?? (savedMe ? { queue_id: savedMe.queue_id, x: savedMe.x, y: savedMe.y } : null);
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
      await api.joinQueue(selected.id, Math.round(tap.x), Math.round(tap.y));
      setMyPos({ queue_id: selected.id, x: tap.x, y: tap.y }); // doar după {ok:true}
      say(`Ești la coadă: ${selected.name}`, 'success');
      setSelectedId(null);
      refreshPositions();
    } catch (e) {
      say(errorText(e), 'error');
    } finally {
      setJoining(false);
    }
  };

  /** Ai lăsat punctul: dacă e într-o coadă, te mută acolo; altfel revine unde era. */
  const onDragEnd = async (e: DragEndEvent) => {
    const marker = e.target as LeafletMarker;
    const p = toPixel(marker.getLatLng());
    const back = () => marker.setLatLng(toLatLng(myPos ?? draft));
    const q = queueAt(p, queues);
    if (!q) {
      if (myPos) back();
      else setDraft(p);
      say('Pune punctul într-o coadă (zonele colorate)');
      return;
    }
    try {
      await api.joinQueue(q.id, Math.round(p.x), Math.round(p.y));
      setMyPos({ queue_id: q.id, x: p.x, y: p.y });
      setSelectedId(null);
      say(`Ești la coadă: ${q.name}`, 'success');
      refreshPositions();
    } catch (err) {
      back();
      say(errorText(err), 'error');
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
      refreshPositions();
    } catch (e) {
      say(errorText(e), 'error');
    } finally {
      setFinding(false);
    }
  };

  /** 1 vs 1 cu un jucător solo de pe hartă: trimite provocarea și deschide ecranul Battle. */
  const challengePlayer = async () => {
    if (!player) return;
    setChallenging(true);
    try {
      await startSoloBattle(player);
      navigate('/battle');
    } catch (e) {
      say(errorText(e), 'error');
      setChallenging(false);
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
    <div className="map-screen">
      <FestivalMap map={mapInfo} onTap={onTap} onReady={setLeaflet}>
        {layers.pois && <PoiLayer pois={pois} />}
        <QueueLayer queues={queues} density={density} showOutlines={layers.queues} showDensity={layers.density} selectedId={selectedId} />
        {teamsAllowed && layers.teams && teamMarkers && <TeamLayer markers={teamMarkers} queues={queues} myTeamId={myTeam?.id ?? null} />}
        {teamsAllowed && layers.players && playerMarkers && <PlayerLayer players={playerMarkers} queues={queues} onSelect={setPlayer} />}
        {teamsAllowed && layers.teams && myTeam && positions && <TeammateLayer members={positions} color={myTeam.color} />}
        {!otherFestival && (
          <Marker position={toLatLng(myPos ?? draft)} icon={myPos ? meIcon : draftIcon} draggable autoPan
            keyboard={false} zIndexOffset={2000} eventHandlers={{ dragend: onDragEnd }} />
        )}
      </FestivalMap>

      <header className="safe-top pointer-events-none absolute inset-x-0 top-0 z-[1000]">
        <div className="pointer-events-auto mx-3 mb-2 flex items-center justify-between rounded-2xl border border-line bg-surface/90 px-4 py-2 shadow-lg backdrop-blur">
          <span className="text-lg font-extrabold">{festival.name}</span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted">{me ? `${me.display_name} · ${AGE_LABEL[me.age_group]}` : '…'}</span>
            <ThemeToggle />
          </div>
        </div>
        <div className="pointer-events-auto"><LayerToggle layers={layers} onChange={setLayers} teamsAllowed={teamsAllowed} /></div>
        {me && me.age_group === '14_15' && !otherFestival && (
          <div className="pointer-events-auto mx-3 mt-1 rounded-xl border border-line bg-surface-2/95 px-4 py-2 text-center text-sm font-medium shadow">
            Harta echipelor e disponibilă de la 16 ani
          </div>
        )}
        {otherFestival && (
          <div className="pointer-events-auto mx-3 mt-1 rounded-xl border border-line bg-surface-2/95 px-4 py-2 text-center text-sm font-medium shadow">
            Biletul tău e pentru alt festival. Harta lui vine în curând.
          </div>
        )}
      </header>

      {!myPos && !otherFestival && !selected && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] p-3">
          <p className="rounded-2xl border border-line bg-surface/95 px-4 py-3 text-center text-sm font-medium shadow-lg">
            Trage punctul portocaliu în coada în care stai
          </p>
        </div>
      )}

      {myPos && !selected && !teamOpen && (
        <div className="absolute inset-x-0 bottom-0 z-[1000] p-3">
          {myTeam ? (
            <button onClick={() => setTeamOpen(true)} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-line bg-surface text-[17px] font-bold shadow-lg">
              <span className="h-4 w-4 rounded-full" style={{ background: myTeam.color }} /> {myTeam.name} · {myTeam.members.length} membri
            </button>
          ) : (
            <Button onClick={findTeam} loading={finding} className="min-h-14 w-full shadow-lg">Găsește echipă</Button>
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
                <p className="text-sm text-muted">{queues.find((q) => q.id === myTeam.queue_id)?.name}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {myTeam.members.map((m) => (
                <span key={m.user_id} className={`rounded-full px-3 py-1 text-sm ${m.user_id === me?.id ? 'bg-accent text-white' : 'bg-surface-2'}`}>{m.display_name}</span>
              ))}
            </div>
            {myTeam.common_artists.length > 0 && (
              <p className="text-sm"><span className="font-semibold">Artiști comuni: </span><span className="text-muted">{myTeam.common_artists.slice(0, 5).join(', ')}</span></p>
            )}
          </div>
        )}
      </Sheet>

      <Sheet open={!!player} onClose={() => setPlayer(null)}>
        {player && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Avatar name={player.name} url={player.avatar_url} size={56} className="border-[3px] border-accent" />
              <div className="min-w-0">
                <h2 className="truncate text-xl font-bold leading-tight">{player.name}</h2>
                <p className="text-sm text-muted">
                  Joacă singur la {queues.find((q) => q.id === player.queue_id)?.name ?? 'coadă'}
                  {player.common > 0 ? ` · ${player.common} ${player.common === 1 ? 'artist comun' : 'artiști comuni'}` : ''}
                </p>
              </div>
            </div>
            <Button onClick={challengePlayer} loading={challenging} className="w-full">Provoacă la 1 vs 1</Button>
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
              <div className="rounded-xl bg-surface-2 p-3"><div className="text-2xl font-bold">{selDensity?.count ?? '—'}</div><div className="text-xs text-muted">oameni la coadă</div></div>
              <div className="rounded-xl bg-surface-2 p-3"><div className="text-2xl font-bold">~{selDensity?.wait_min ?? '—'} min</div><div className="text-xs text-muted">timp estimat</div></div>
            </div>
            {suggestion && (
              <div className="flex items-center gap-3 rounded-xl border border-ok/40 bg-ok/10 p-3">
                <p className="flex-1 text-sm">
                  La <b>{suggestion.queue.name}</b> aștepți ~{suggestion.wait_min} min
                  <span className="text-ok"> (−{suggestion.saves_min} min)</span>
                </p>
                <button onClick={() => goTo(suggestion.queue.id)} className="min-h-11 shrink-0 rounded-xl bg-ok px-3 text-sm font-semibold text-bg">Arată pe hartă</button>
              </div>
            )}
            {tap ? (
              <Button onClick={join} loading={joining} className="w-full">
                {myPos?.queue_id === selected.id ? 'Mută-mă aici' : 'Sunt aici'}
              </Button>
            ) : (
              <p className="rounded-xl bg-surface-2 p-3 text-center text-sm text-muted">Când ajungi acolo, atinge coada pe hartă și apasă „Sunt aici”.</p>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
