/**
 * Implementarea mock a lui `api`. Joacă rolul SERVERULUI: aplică aceleași reguli ca Edge Functions + SQL din plan
 * (point-in-polygon, filtre de vârstă, ghost, match_user). Latență simulată 150–400 ms.
 * questions.json se importă DOAR aici (pentru battle-uri, RT-01), niciodată în UI.
 */
import { z } from 'zod';
import { artists, festival, queues } from '../data/festivals/nibiru';
import questionsJson from '../data/festivals/nibiru/questions.json';
import { QuestionSchema } from '../data/schemas';
import type { AgeGroup } from '../data/schemas';
import { pointInPolygon } from '../lib/geo';
import type { PixelTuple } from '../lib/mapCoords';
import { hashString } from '../lib/rng';
import { ApiError, type JoinQueueRequest, type Profile, type Team, type TeamMarker } from '../types';
import type { Api } from './api';
import {
  DENSITY_TICK_MS, TEAM_COLORS, TEAM_NAMES, centerOf, commonArtists, densityFor, generateWorld, jaccard,
  type MockTeam,
} from './mock/world';

const MAX_TEAM = 6;
const ME_ID = 'me';
const world = generateWorld(queues, artists.map((a) => a.name));
const botById = new Map(world.bots.map((b) => [b.id, b]));

function demoAgeGroup(): AgeGroup {
  if (typeof window === 'undefined') return '18_plus';
  const fromUrl = new URLSearchParams(window.location.search).get('as');
  if (fromUrl === '14_15' || fromUrl === '16_17' || fromUrl === '18_plus') {
    localStorage.setItem('qu.mock.age', fromUrl);
    return fromUrl;
  }
  const saved = localStorage.getItem('qu.mock.age');
  return saved === '14_15' || saved === '16_17' ? saved : '18_plus';
}

const state = {
  me: {
    id: ME_ID, display_name: 'Tu', age_group: demoAgeGroup(), festival_id: festival.id,
    artists: artists.slice(0, 5).map((a) => a.name), is_ghost: false,
  } as Profile,
  position: null as { queue_id: string; x: number; y: number } | null,
  myTeamId: null as string | null,
};

const latency = <T>(fn: () => T): Promise<T> =>
  new Promise((resolve, reject) => setTimeout(() => { try { resolve(fn()); } catch (e) { reject(e); } }, 150 + Math.random() * 250));

function memberInfo(id: string) {
  if (id === ME_ID) {
    if (!state.position) return null;
    return { id, display_name: state.me.display_name, artists: state.me.artists, x: state.position.x, y: state.position.y, is_ghost: state.me.is_ghost };
  }
  const b = botById.get(id);
  return b ? { id, display_name: b.display_name, artists: b.artists, x: b.x, y: b.y, is_ghost: b.is_ghost } : null;
}

function toTeam(t: MockTeam): Team {
  const members = t.member_ids.map(memberInfo).filter((m): m is NonNullable<typeof m> => !!m);
  return {
    id: t.id, name: t.name, color: t.color, queue_id: t.queue_id, age_group: t.age_group, score: 0, icebreaker: null,
    members: members.map((m) => ({ user_id: m.id, display_name: m.display_name })),
    common_artists: commonArtists(members.map((m) => m.artists)),
  };
}

export const mockApi: Api = {
  getMe: () => latency(() => ({ ...state.me })),

  joinQueue: ({ queueId, x, y }: JoinQueueRequest) => latency(() => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ApiError('BAD_INPUT', 'Coordonate invalide');
    const q = queues.find((qq) => qq.id === queueId);
    if (!q || state.me.festival_id !== festival.id) throw new ApiError('WRONG_FESTIVAL', 'Coada nu e în festivalul tău');
    if (!pointInPolygon([x, y], q.polygon)) throw new ApiError('NOT_IN_POLYGON', 'Punctul nu e în zona cozii');
    state.position = { queue_id: q.id, x: Math.round(x), y: Math.round(y) };
    return { ok: true as const };
  }),

  getQueueDensity: () => latency(() => {
    const tick = Math.floor(Date.now() / DENSITY_TICK_MS);
    return queues.map((q) => densityFor(q, world.bots.filter((b) => b.queue_id === q.id).length, tick));
  }),

  getTeamMarkers: () => latency(() => {
    const g = state.me.age_group;
    if (g === '14_15') return []; // pozițiile 14–15 nu intră niciodată în team_markers
    const out: TeamMarker[] = [];
    for (const t of world.teams) {
      if (t.age_group !== g) continue; // g nu e niciodată 14_15 aici
      const visible = t.member_ids.map(memberInfo).filter((m) => m && !m.is_ghost) as NonNullable<ReturnType<typeof memberInfo>>[];
      if (!visible.length) continue;
      const [x, y] = centerOf(visible.map((m) => [m.x, m.y] as PixelTuple));
      out.push({ team_id: t.id, name: t.name, color: t.color, queue_id: t.queue_id, x, y, size: visible.length });
    }
    return out;
  }),

  /** Oglinda lui match_user din plan: filtru coadă + grupă ÎNAINTE de scor, apoi Jaccard. */
  findTeam: () => latency(() => {
    const pos = state.position;
    if (!pos) throw new ApiError('NOT_IN_QUEUE', 'Intră întâi într-o coadă');
    if (state.myTeamId) throw new ApiError('ALREADY_IN_TEAM', 'Ești deja într-o echipă');
    const me = state.me;
    const artistsOf = (id: string) => memberInfo(id)?.artists ?? [];

    // 1) echipă existentă cu loc, aceeași coadă + grupă, cea mai compatibilă
    const existing = world.teams
      .filter((t) => t.queue_id === pos.queue_id && t.age_group === me.age_group && t.member_ids.length < MAX_TEAM)
      .map((t) => ({ t, score: t.member_ids.reduce((s, id) => s + jaccard(artistsOf(id), me.artists), 0) / t.member_ids.length }))
      .sort((a, b) => b.score - a.score || b.t.member_ids.length - a.t.member_ids.length)[0]?.t;
    if (existing) {
      existing.member_ids.push(ME_ID);
      state.myTeamId = existing.id;
      return toTeam(existing);
    }

    // 2) echipă nouă cu cei mai compatibili 1–4 oameni fără echipă (non-ghost)
    const partners = world.bots
      .filter((b) => b.queue_id === pos.queue_id && b.age_group === me.age_group && !b.is_ghost && !b.team_id)
      .sort((a, b) => jaccard(b.artists, me.artists) - jaccard(a.artists, me.artists))
      .slice(0, 4);
    if (!partners.length) return null;
    const h = hashString(partners.map((p) => p.id).join(','));
    const team: MockTeam = {
      id: `team-${world.teams.length + 1}`, name: TEAM_NAMES[h % TEAM_NAMES.length], color: TEAM_COLORS[h % TEAM_COLORS.length],
      queue_id: pos.queue_id, age_group: me.age_group, member_ids: [...partners.map((p) => p.id), ME_ID],
    };
    partners.forEach((p) => { p.team_id = team.id; });
    world.teams.push(team);
    state.myTeamId = team.id;
    return toTeam(team);
  }),
};

/** Banca de întrebări (cu răspunsul corect) — doar pentru mock-ul de battle (RT-01). Nu se expune UI-ului. */
export const questionBank = z.array(QuestionSchema).parse(questionsJson);

/** Doar pentru teste / debugging. */
export const __mockWorld = world;
