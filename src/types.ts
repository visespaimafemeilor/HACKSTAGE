/**
 * Contracte partajate. Nu exista src/types.ts pe branch, așa că fișierul e creat minimal.
 * Tipurile marcate „PROPUS: de aprobat" nu apar explicit în plan; restul sunt luate din plan (§4, §5).
 */
export type {
  AgeGroup, Artist, Festival, MapInfo, Poi, PoiCategory, Queue, QueueType,
} from './data/schemas';
import type { AgeGroup } from './data/schemas';

/** Plan §5, response claim-ticket. */
export interface Profile {
  id: string;
  display_name: string;
  age_group: AgeGroup;
  festival_id: string;
  artists: string[]; // nume de artiști, ca în exemplul din plan
  is_ghost: boolean;
}

/** Plan §4. */
export interface TeamMember { user_id: string; display_name: string }

/** Plan §4: forma exactă trimisă de match-queue. */
export interface Team {
  id: string;
  name: string;
  color: string;
  queue_id: string;
  age_group: AgeGroup;
  score: number;
  icebreaker: string | null;
  members: TeamMember[];
  common_artists: string[];
}

/** Plan §5: join-queue request (camelCase, exact ca în plan). x, y în pixelii imaginii hărții. */
export interface JoinQueueRequest { queueId: string; x: number; y: number }
export interface OkResponse { ok: true }

// PROPUS: de aprobat — forma unui rând din queue_density (planul spune doar „număr pe coadă").
export type DensityLevel = 'low' | 'medium' | 'high' | 'packed';
export interface QueueDensity {
  queue_id: string;
  count: number;
  level: DensityLevel; // după count / capacity
  wait_min: number; // count / service_rate_per_min, rotunjit
}

// PROPUS: de aprobat — forma unui rând din team_markers (planul spune doar „centrul fiecărei echipe").
export interface TeamMarker {
  team_id: string;
  name: string;
  color: string;
  queue_id: string;
  x: number; // centrul echipei (membri non-ghost), pixeli
  y: number;
  size: number; // membri vizibili
}

/** Plan §5: codurile de eroare din contracte. */
export type ErrorCode =
  | 'INVALID_TICKET' | 'TICKET_USED' | 'BAD_INPUT'
  | 'NOT_IN_POLYGON' | 'WRONG_FESTIVAL'
  | 'NOT_IN_QUEUE' | 'ALREADY_IN_TEAM'
  | 'FORBIDDEN';

// PROPUS: de aprobat — eroarea aruncată de api, echivalentul lui 400 {"error": {"code", "message"}}.
export class ApiError extends Error {
  constructor(public code: ErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}
