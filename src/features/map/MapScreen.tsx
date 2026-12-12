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
import { usePlayerMarkers, useQueueDensity, useTeamMarkers, useTeammatePositions, useTonightCrowd } from './hooks';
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
import { Icon } from '../../components/icons';
import type { Festival, PlayerMarker, Team, TonightConcert, TonightCrowd } from '../../types';
import festivals from '../user/data/festivals.json';
import { startSoloBattle } from '../battle/currentBattle';
import { Avatar } from '../user/Avatar';
import TonightCard from '../tonight/TonightCard';
import TonightSection from '../tonight/TonightSection';
import { markSeen, seenToday } from '../tonight/seen';
import { escapeHtml } from './htmlSafe';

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
  const [teamOpen, setTeamOpen] = useState(false);
  const [leaflet, setLeaflet] = useState<LeafletMap | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [tonightOpen, setTonightOpen] = useState(false);
  // sondajul „diseară”: cardul s-a închis în sesiunea asta / rezultatul votului de acum / scena arătată pe hartă
  const [tonightClosed, setTonightClosed] = useState(false);
  const [tonightResult, setTonightResult] = useState<TonightCrowd | null>(null);
  const [stage, setStage] = useState<TonightConcert | null>(null);
  const say = useCallback((text: string, tone?: ToastMsg['tone']) => setToast({ id: Date.now(), text, tone }), []);

  const otherFestival = !!me && me.festival_id !== festival.id;
  const myFestivalName = (festivals as Festival[]).find((f) => f.id === me?.festival_id)?.name ?? festival.name;
  const teamsAllowed = !!me && me.age_group !== '14_15' && !otherFestival; // 14–15: fără hartă cu persoane

  useEffect(() => {
    let active = true;
    const unsubscribe = api.onTeam((team) => active && setMyTeam(team));
    api.getMyTeam().then((team) => active && setMyTeam(team)).catch((error) => say(errorText(error), 'error'));
    return () => { active = false; unsubscribe(); };
  }, [say]);

  const { data: densityList, error: densityError } = useQueueDensity();
  const density = useMemo(() => {
    const m = new Map<string, DensityView>();
    for (const d of densityList ?? []) {
      const q = queues.find((x) => x.id === d.queue_id);
      if (q) m.set(d.queue_id, toDensityView(d, q));
    }
    return m;
  }, [densityList]);
  const { data: teamMarkers } = useTeamMarkers(teamsAllowed);
  const { data: playerMarkers } = usePlayerMarkers(teamsAllowed);
  const { data: positions, refresh: refreshPositions } = useTeammatePositions(teamsAllowed);
  const { data: polledTonight, error: tonightError, refresh: refreshTonight } = useTonightCrowd(!!me && !otherFestival);
  // rezultatul votului se vede imediat, până aduce polling-ul datele noi
  const [votedTonight, setVotedTonight] = useState<TonightCrowd | null>(null);
  const tonight = votedTonight ?? polledTonight;
  const afterVote = (res: TonightCrowd) => {
    setVotedTonight(res);
    if (me) markSeen(me.id, res.day);
    refreshTonight().then(() => setVotedTonight(null));
  };

  // după un refresh al paginii, punctul tău vine de la server până îl muți tu
  const savedMe = positions?.find((m) => m.is_me);
  const myPos = movedPos ?? (savedMe ? { queue_id: savedMe.queue_id, x: savedMe.x, y: savedMe.y } : null);
  const selected = queues.find((q) => q.id === selectedId) ?? null;
  const selDensity = selected ? density.get(selected.id) : undefined;
  const suggestion = selected ? suggestAlternative(selected.id, queues, density) : null;
  // cardul: o dată pe zi, doar cât stai la coadă; după vot rămâne deschis cu rezultatele până îl închizi
  const showTonight = !!me && !!tonight && !!myPos && !tonightClosed
    && (!!tonightResult || (!tonight.voted && !seenToday(me.id, tonight.day)));
  const closeTonight = () => {
    if (me && tonight) markSeen(me.id, tonight.day);
    setTonightClosed(true);
  };

  const onTap = (p: PixelPoint) => {
    const q = queueAt(p, queues);
    setStage(null);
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
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    leaflet?.flyTo(toLatLng(q.anchor), Math.max(leaflet.getZoom(), 0.5), { duration: 0.6, animate: !reduce });
    setListOpen(false);
    setSelectedId(q.id);
    setTap(null);
  };

  /** Tap pe un concert: harta zboară la scenă și o marchează cu artistul și ora. */
  const showStage = (c: TonightConcert) => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    leaflet?.flyTo(toLatLng([c.stage_x, c.stage_y]), Math.max(leaflet.getZoom(), 0.5), { duration: 0.6, animate: !reduce });
    setListOpen(false);
    setTonightOpen(false);
    setSelectedId(null);
    setStage(c);
  };

  return (
    <div className="map-screen">
      <FestivalMap map={mapInfo} onTap={onTap} onReady={setLeaflet}>
        {layers.pois && <PoiLayer pois={pois} />}
        <QueueLayer queues={queues} density={density} showOutlines={layers.queues} showDensity={layers.density} selectedId={selectedId} />
        {teamsAllowed && layers.teams && teamMarkers && <TeamLayer markers={teamMarkers} queues={queues} myTeamId={myTeam?.id ?? null} />}
        {teamsAllowed && layers.players && playerMarkers && <PlayerLayer players={playerMarkers} queues={queues} onSelect={setPlayer} />}
        {teamsAllowed && layers.teams && myTeam && positions && <TeammateLayer members={positions} color={myTeam.color} />}
        {stage && (
          <Marker position={toLatLng([stage.stage_x, stage.stage_y])} interactive={false} keyboard={false} zIndexOffset={1500}
            icon={divIcon({
              html: `<div class="qu-stage" style="--lvl:${LEVEL_COLOR[stage.level]}"><span class="qu-stage-label">${escapeHtml(stage.artist_name)} · ${escapeHtml(stage.starts_at)}<small>${escapeHtml(stage.stage_name)}</small></span><span class="qu-stage-dot"></span></div>`,
              className: 'qu-passthrough', iconSize: [0, 0],
            })} />
        )}
        {!otherFestival && (
          <Marker position={toLatLng(myPos ?? draft)} icon={myPos ? meIcon : draftIcon} draggable autoPan
            keyboard={false} zIndexOffset={2000} eventHandlers={{ dragend: onDragEnd }} />
        )}
      </FestivalMap>

      <header className="safe-top pointer-events-none absolute inset-x-0 top-0 z-[1000]">
        <div className="pointer-events-auto mx-3 mb-2 flex items-center justify-between gap-2 rounded-full bg-surface py-1 pl-5 pr-1 shadow-[0_1px_3px_rgba(0,0,0,.25)]">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold leading-tight">{otherFestival ? myFestivalName : festival.name}</h1>
            <p className="truncate text-xs text-muted">{me ? `${me.display_name} · ${AGE_LABEL[me.age_group]}` : 'Se încarcă profilul…'}</p>
          </div>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => { setSelectedId(null); setTeamOpen(false); setTonightOpen(false); setListOpen(true); }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-2 px-3.5 text-sm font-medium hover:bg-line"
            >
              <Icon name="list" className="h-5 w-5" />
              Cozi
            </button>
            {!otherFestival && (
              <button
                type="button"
                onClick={() => { setSelectedId(null); setTeamOpen(false); setListOpen(false); setTonightOpen(true); }}
                className="relative ml-1.5 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-2 px-3.5 text-sm font-medium hover:bg-line"
              >
                <Icon name="music" className="h-5 w-5" />
                Scene
                {tonight && !tonight.voted && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent" aria-label="ai de votat azi" />}
              </button>
            )}
            <ThemeToggle />
          </div>
        </div>
        <div className="pointer-events-auto"><LayerToggle layers={layers} onChange={setLayers} teamsAllowed={teamsAllowed} /></div>
        {me && me.age_group === '14_15' && !otherFestival && (
          <p className="pointer-events-auto mx-3 mt-1 rounded-2xl bg-surface px-4 py-2.5 text-sm">
            Echipele de pe hartă se văd de la 16 ani. Cozile și timpii de așteptare îi vezi oricum.
          </p>
        )}
        {otherFestival && (
          <p className="pointer-events-auto mx-3 mt-1 rounded-2xl bg-surface px-4 py-2.5 text-sm">
            Harta {myFestivalName} nu e încă în aplicație. Mai jos e harta Nibiru, doar ca exemplu.
          </p>
        )}
        {densityError != null && (
          <p role="alert" className="pointer-events-auto mx-3 mt-1 flex items-center gap-2 rounded-2xl bg-surface px-4 py-2.5 text-sm">
            <Icon name="alert" className="h-4 w-4 shrink-0 text-danger" />
            Nu am putut actualiza timpii de așteptare. Reîncercăm la fiecare 10 secunde.
          </p>
        )}
      </header>

      {!myPos && !otherFestival && !selected && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] p-3">
          <p className="rounded-2xl bg-surface px-4 py-3 text-center text-sm font-medium shadow-[0_1px_3px_rgba(0,0,0,.25)]">
            Trage punctul portocaliu în coada în care stai
          </p>
        </div>
      )}

      {myPos && !selected && !teamOpen && (
        <div className="absolute inset-x-0 bottom-0 z-[1000] space-y-2 p-3">
          {showTonight && tonight && (
            <TonightCard
              crowd={tonight}
              result={tonightResult}
              onVoted={(res) => { setTonightResult(res); afterVote(res); }}
              onClose={closeTonight}
              onShowStage={showStage}
              onShowAll={() => { closeTonight(); setTeamOpen(false); setListOpen(false); setTonightOpen(true); }}
            />
          )}
          {myTeam ? (
            <button type="button" onClick={() => setTeamOpen(true)} className="mx-auto flex min-h-14 w-full max-w-md items-center justify-center gap-2 rounded-full bg-surface text-base font-semibold shadow-[0_1px_3px_rgba(0,0,0,.25)]">
              <span className="h-3 w-3 rounded-full" style={{ background: myTeam.color }} aria-hidden /> {myTeam.name} · {myTeam.members.length} {myTeam.members.length === 1 ? 'membru' : 'membri'}
            </button>
          ) : (
            <Button onClick={() => navigate('/team')} className="mx-auto flex min-h-14 w-full max-w-md">Găsește sau acceptă o echipă</Button>
          )}
        </div>
      )}

      <Sheet open={teamOpen && !!myTeam} onClose={() => setTeamOpen(false)} label="Echipa ta">
        {myTeam && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: myTeam.color }} aria-hidden />
              <div>
                <h2 className="text-xl font-semibold leading-tight tracking-tight">{myTeam.name}</h2>
                <p className="text-sm text-muted">{queues.find((q) => q.id === myTeam.queue_id)?.name}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {myTeam.members.map((m) => (
                <span key={m.user_id} className={`rounded-full px-3.5 py-1.5 text-sm ${m.user_id === me?.id ? 'bg-accent text-on-accent' : 'bg-surface-2'}`}>{m.display_name}{m.user_id === me?.id ? ' (tu)' : ''}</span>
              ))}
            </div>
            {myTeam.common_artists.length > 0 && (
              <p className="text-sm"><span className="font-semibold">Artiști comuni: </span><span className="text-muted">{myTeam.common_artists.slice(0, 5).join(', ')}</span></p>
            )}
          </div>
        )}
      </Sheet>

      <Sheet open={!!player} onClose={() => setPlayer(null)} label={player ? `Jucătorul ${player.name}` : 'Jucător'}>
        {player && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Avatar name={player.name} url={player.avatar_url} size={56} />
              <div className="min-w-0">
                <h2 className="display truncate text-2xl font-bold leading-tight">{player.name}</h2>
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

      <Sheet open={tonightOpen} onClose={() => setTonightOpen(false)} label="Diseară la scene">
        <TonightSection
          crowd={tonight}
          loading={!tonight && tonightError == null}
          failed={tonightError != null}
          onVoted={(res) => { setTonightClosed(true); afterVote(res); }}
          onShowStage={showStage}
        />
      </Sheet>

      <Sheet open={listOpen} onClose={() => setListOpen(false)} label="Lista cozilor">
        <h2 className="page-title">Cozi</h2>
        <p className="mt-1 text-sm text-muted">Ordonate după timpul estimat. Alege una ca s-o vezi pe hartă.</p>
        {!densityList && densityError == null && <p role="status" className="mt-4 text-sm text-muted">Se încarcă timpii de așteptare…</p>}
        <ul className="mt-3 divide-y divide-line">
          {[...queues]
            .sort((a, b) => (density.get(a.id)?.wait_min ?? Infinity) - (density.get(b.id)?.wait_min ?? Infinity))
            .map((q) => {
              const d = density.get(q.id);
              return (
                <li key={q.id}>
                  <button type="button" onClick={() => goTo(q.id)} className="flex min-h-12 w-full items-center gap-3 text-left hover:text-accent-ink">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: d ? LEVEL_COLOR[d.level] : 'var(--color-line)' }} aria-hidden />
                    <span className="flex-1 truncate">{q.name}</span>
                    <span className="text-sm tabular-nums text-muted">{d ? `~${d.wait_min} min · ${LEVEL_LABEL[d.level]}` : 'fără date'}</span>
                  </button>
                </li>
              );
            })}
        </ul>
      </Sheet>

      <Sheet open={!!selected} onClose={() => setSelectedId(null)} label={selected ? `Coada ${selected.name}` : 'Coadă'}>
        {selected && (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <h2 className="display text-2xl font-bold leading-tight">{selected.name}</h2>
              {selDensity && (
                <span className="shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-[#12110f]" style={{ background: LEVEL_COLOR[selDensity.level] }}>
                  {LEVEL_LABEL[selDensity.level]}
                </span>
              )}
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-surface-2 p-4"><dt className="eyebrow">Timp estimat</dt><dd className="display mt-1 text-4xl font-bold tabular-nums">{selDensity ? `~${selDensity.wait_min} min` : '—'}</dd></div>
              <div className="rounded-2xl bg-surface-2 p-4"><dt className="eyebrow">La coadă</dt><dd className="display mt-1 text-4xl font-bold tabular-nums">{selDensity?.count ?? '—'}</dd></div>
            </dl>
            {suggestion && (
              <div className="flex items-center gap-3 border-l-2 border-ok py-1 pl-3">
                <p className="flex-1 text-sm">
                  La <b>{suggestion.queue.name}</b> aștepți ~{suggestion.wait_min} min
                  <span className="text-ok"> (−{suggestion.saves_min} min)</span>
                </p>
                <button type="button" onClick={() => goTo(suggestion.queue.id)} className="min-h-11 shrink-0 rounded-full bg-surface-2 px-4 text-sm font-semibold hover:bg-line">Arată pe hartă</button>
              </div>
            )}
            {tap ? (
              <Button onClick={join} loading={joining} className="w-full">
                {myPos?.queue_id === selected.id ? 'Mută-mă aici' : 'Sunt aici'}
              </Button>
            ) : (
              <p className="text-sm text-muted">Când ajungi acolo, atinge coada pe hartă și apasă „Sunt aici”.</p>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
