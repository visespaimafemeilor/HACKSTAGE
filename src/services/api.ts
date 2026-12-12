/**
 * Interfața de servicii: UI-ul apelează DOAR `api`. Mock acum, Supabase când e gata (BE-08 / FE-08).
 * Aici e doar partea de hartă; sesiunea/onboarding și battle-urile le adaugă restul echipei.
 */
import type { JoinQueueRequest, OkResponse, Profile, QueueDensity, Team, TeamMarker } from '../types';
import { mockApi } from './api.mock';

export interface Api {
  /** PROPUS: de aprobat — profilul curent (în mock: profil demo, grupa din ?as=14_15|16_17|18_plus). */
  getMe(): Promise<Profile>;
  /** join-queue: {ok:true} sau ApiError NOT_IN_POLYGON | WRONG_FESTIVAL. */
  joinQueue(req: JoinQueueRequest): Promise<OkResponse>;
  /** queue_density: numere, fără identități. */
  getQueueDensity(): Promise<QueueDensity[]>;
  /** team_markers: centrele echipelor din grupa ta, fără ghost, niciodată 14–15. */
  getTeamMarkers(): Promise<TeamMarker[]>;
  /** match-queue: Team sau null; ApiError NOT_IN_QUEUE | ALREADY_IN_TEAM. */
  findTeam(): Promise<Team | null>;
}

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS !== 'false';

const notReady = (): never => { throw new Error('api.supabase.ts nu e încă implementat (VITE_USE_MOCKS=false)'); };
const supabaseApi: Api = {
  getMe: notReady, joinQueue: notReady, getQueueDensity: notReady, getTeamMarkers: notReady, findTeam: notReady,
};

export const api: Api = USE_MOCKS ? mockApi : supabaseApi;
