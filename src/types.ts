// Contract 1/4: tipurile comune (PA-02). Orice schimbare se discută cu toată echipa.

export type AgeGroup = '14_15' | '16_17' | '18_plus'
export type FestivalId = 'beach-please' | 'nibiru'

export interface Festival {
  id: FestivalId
  name: string
  /** ISO date (YYYY-MM-DD); grupa de vârstă se calculează la această dată */
  starts_on: string
}

/** Răspunsul claim-ticket. age_group vine doar de la server, nu se poate modifica. */
export interface Profile {
  id: string
  display_name: string
  age_group: AgeGroup
  festival_id: FestivalId
  artists: string[]
  is_ghost: boolean
}

/** Singurele câmpuri pe care utilizatorul le poate schimba (grant update pe profiles). */
export type ProfilePatch = Partial<Pick<Profile, 'display_name' | 'artists' | 'is_ghost'>>

export interface ClaimTicketRequest {
  ticket: string
  displayName: string
  artists: string[]
}

export interface TeamMember {
  user_id: string
  display_name: string
}

/** matching = format de match_user; friends = creat de un utilizator, cu prieteni invitați */
export type TeamOrigin = 'matching' | 'friends'

export interface Team {
  id: string
  name: string
  color: string
  queue_id: string
  age_group: AgeGroup
  score: number
  icebreaker: string | null
  members: TeamMember[]
  common_artists: string[]
  origin: TeamOrigin
  /** prieteni invitați care n-au răspuns încă; ocupă loc în cele 6 */
  pending_invites: TeamMember[]
}

/** Un prieten adăugat prin codul lui. Doar din același festival și aceeași grupă de vârstă. */
export interface Friend {
  user_id: string
  display_name: string
  /** e deja într-o echipă (a ta sau alta), deci nu poate fi invitat */
  in_team: boolean
}

/** O invitație primită într-o echipă de prieteni. */
export interface TeamInvite {
  team_id: string
  team_name: string
  color: string
  from_name: string
  members_count: number
}

export interface QueueDensity {
  queue_id: string
  count: number
}

export interface TeamMarker {
  team_id: string
  name: string
  color: string
  x: number
  y: number
  size: number
}

/** Poziția mea sau a unui coleg de echipă (teammate_positions). Ghost și 14–15 nu apar niciodată. */
export interface MemberPosition {
  user_id: string
  display_name: string
  queue_id: string
  x: number
  y: number
  is_me: boolean
}

export type BattleStatus = 'pending' | 'active' | 'finished' | 'declined'

export interface Battle {
  id: string
  team_a: string
  team_b: string
  status: BattleStatus
  current_q: number
  total_q: number
  q_ends_at: string | null
  score_a: number
  score_b: number
  winner: string | null
  last_reveal: { idx: number; correct: number } | null
}

/** Un rând din clasament: echipele din festivalul și grupa ta (RLS pe teams), după scor. */
export interface LeaderboardEntry {
  team_id: string
  name: string
  color: string
  score: number
}

/** Întrebarea curentă, fără câmpul correct. */
export interface BattleQuestion {
  idx: number
  text: string
  options: string[]
  ends_at: string
}

export type ApiErrorCode =
  | 'INVALID_TICKET'
  | 'TICKET_USED'
  | 'BAD_INPUT'
  | 'NOT_IN_POLYGON'
  | 'WRONG_FESTIVAL'
  | 'NOT_IN_QUEUE'
  | 'ALREADY_IN_TEAM'
  | 'FORBIDDEN'
  | 'TEAM_FULL'
  | 'UNAUTHENTICATED'
  | 'NOT_IMPLEMENTED'

export class ApiError extends Error {
  readonly code: ApiErrorCode
  constructor(code: ApiErrorCode, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

export const ARTISTS_MIN = 3
export const ARTISTS_MAX = 10
export const DISPLAY_NAME_MIN = 2
export const DISPLAY_NAME_MAX = 20
/** maximum de oameni într-o echipă, inclusiv invitațiile în așteptare */
export const TEAM_MAX = 6
export const TEAM_NAME_MIN = 3
export const TEAM_NAME_MAX = 24
