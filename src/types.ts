// Contract 1/4: tipurile comune (PA-02). Orice schimbare se discută cu toată echipa.

export type AgeGroup = '14_15' | '16_17' | '18_plus'
export type FestivalId = 'beach-please' | 'nibiru'

export interface Festival {
  id: FestivalId
  name: string
  /** ISO date (YYYY-MM-DD); grupa de vârstă se calculează la această dată */
  starts_on: string
}

/**
 * Răspunsurile „despre tine” de la onboarding, folosite la potrivirea cu alți oameni (match_score).
 * Valorile sunt id-urile din src/features/user/aboutMe.ts. Profilurile făcute înainte au listele goale și null.
 */
export interface ProfileAbout {
  genres: string[]
  interests: string[]
  languages: string[]
  looking_for: string[]
  festival_vibe: string | null
  social_style: string | null
  play_style: string | null
}

/** Răspunsul claim-ticket. age_group vine doar de la server, nu se poate modifica. */
export interface Profile extends ProfileAbout {
  id: string
  display_name: string
  age_group: AgeGroup
  festival_id: FestivalId
  artists: string[]
  is_ghost: boolean
  /** Poza de profil, dacă și-a pus una (opțională). Se schimbă doar prin setAvatar / removeAvatar. */
  avatar_url?: string | null
}

/** Singurele câmpuri pe care utilizatorul le poate schimba (grant update pe profiles). */
export type ProfilePatch = Partial<Pick<Profile, 'display_name' | 'artists' | 'is_ghost'> & ProfileAbout>

export interface ClaimTicketRequest {
  ticket: string
  displayName: string
  artists: string[]
  /** opțional, ca o versiune veche a aplicației (PWA din cache) să poată intra în continuare */
  about?: ProfileAbout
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
  /** câte mesaje private de la el n-ai citit încă (lipsă = 0) */
  unread?: number
}

/** O invitație primită într-o echipă de prieteni. */
export interface TeamInvite {
  team_id: string
  team_name: string
  color: string
  from_name: string
  members_count: number
}

export interface TeamMatchProposalMember extends TeamMember {
  status: 'pending' | 'accepted'
}

/** Matchmaking proposal; no proposed member joins until every pending member accepts. */
export interface TeamMatchProposal {
  id: string
  team_name: string
  color: string
  queue_id: string
  age_group: AgeGroup
  created_by: string
  created_by_name: string
  members: TeamMatchProposalMember[]
}

/** Un mesaj din chatul echipei (se păstrează 24 de ore). */
/** none = nimic; sent = ai trimis cerere (sau ți-a refuzat-o, fără să afli); received = ți-a trimis el; friends */
export type FriendStatus = 'none' | 'sent' | 'received' | 'friends'

/** Rezultatul adăugării după cod: 'sent' = cerere în așteptare, 'friends' = v-ați adăugat reciproc. */
export interface AddFriendResult {
  status: Extract<FriendStatus, 'sent' | 'friends'>
  display_name: string
}

/**
 * Profilul unui coleg din echipa ta (get_teammate_profile). Fără vârstă, festival, cod de prieten sau poziție.
 * common_artists = artiștii lui pe care îi ai și tu.
 */
export interface TeammateProfile extends ProfileAbout {
  user_id: string
  display_name: string
  avatar_url: string | null
  artists: string[]
  common_artists: string[]
  friend_status: FriendStatus
}

/** O cerere de prietenie primită, încă fără răspuns. */
export interface FriendRequest {
  user_id: string
  display_name: string
  avatar_url: string | null
  created_at: string
}

export interface TeamMessage {
  id: string
  user_id: string
  display_name: string
  body: string
  /** cheia mesajului rapid, dacă e unul (vezi src/features/team/chat.ts) */
  preset: string | null
  created_at: string
  is_me: boolean
}

/** Ce trimiți: text liber (16+) sau un mesaj rapid. */
export type TeamMessageInput = { body: string; preset?: never } | { preset: string; body?: never }

/** O echipă din jur în care poți cere să intri (din festivalul și grupa ta, cu loc liber, fără ghost). */
export interface NearbyTeam {
  team_id: string
  name: string
  color: string
  size: number
  queue_id: string | null
  queue_name: string | null
  /** e la aceeași coadă cu tine */
  same_queue: boolean
  /** distanța pe hartă, în pixeli; null la 14–15 sau când nu se știe */
  distance: number | null
  /** artiștii tăi pe care îi ascultă și cineva din echipă */
  common_artists: string[]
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

/**
 * Un jucător fără echipă, pe hartă. Poziția NU e cea exactă: e centrul (anchor-ul) cozii în care stă,
 * ca regula „fără poziții exacte” din plan să rămână valabilă. Apar doar jucători din festivalul și
 * grupa ta, fără ghost mode, niciodată de 14–15 ani. Apare cu numele ales de el la onboarding și cu
 * poza de profil, dacă și-a pus una.
 */
export interface PlayerMarker {
  user_id: string
  /** numele afișat (display_name), ales de jucător */
  name: string
  /** poza de profil sau null (atunci UI-ul arată inițiala) */
  avatar_url: string | null
  queue_id: string
  x: number
  y: number
  /** câți artiști aveți în comun */
  common: number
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

/** Aceleași praguri ca la cozi (queue_density): < 35% liber, < 65% moderat, < 90% aglomerat, altfel plin. */
export type CrowdLevel = 'low' | 'medium' | 'high' | 'packed'

/** Un concert de azi, cu estimarea publicului din sondajul „Pe cine vrei să vezi diseară?”. Doar agregate. */
export interface TonightConcert {
  artist_id: string
  artist_name: string
  stage_id: string
  stage_name: string
  /** poziția scenei pe hartă, în pixelii imaginii */
  stage_x: number
  stage_y: number
  /** ora de început, HH:MM (ora României) */
  starts_at: string
  /** cât din festival vrea să vină (0–1): voturi netezite cu popularitatea artistului */
  share: number
  /** share × publicul așteptat azi, rotunjit la sute; null sub 20 de răspunsuri */
  estimated_people: number | null
  /** față de capacitatea scenei */
  level: CrowdLevel
  /** cu câte minute înainte să ajungi: 0, 10, 25 sau 45 */
  arrive_early_min: number
  /** l-ai ales tu azi */
  mine: boolean
}

export interface TonightCrowd {
  /** ziua calendaristică a sondajului (YYYY-MM-DD, ora României) */
  day: string
  /** a câta zi din programul festivalului se cântă azi (1…n) */
  festival_day: number
  /** cel puțin 20 de răspunsuri azi; altfel fără cifre absolute */
  enough: boolean
  /** ai votat deja azi */
  voted: boolean
  /** după ora de început */
  concerts: TonightConcert[]
}

/** Maximum de artiști aleși în sondaj, pe zi. */
export const TONIGHT_PICKS_MAX = 3

export type BattleStatus = 'pending' | 'active' | 'finished' | 'declined'

/** 'team' = echipă contra echipă; 'solo' = 1 vs 1, iar team_a / team_b / winner sunt id-uri de jucători. */
export type BattleMode = 'team' | 'solo'

export interface Battle {
  id: string
  team_a: string
  team_b: string
  status: BattleStatus
  current_q: number
  total_q: number
  /** câte secunde are fiecare întrebare (ales de cine provoacă); lipsă = 15 */
  q_seconds?: number
  q_ends_at: string | null
  score_a: number
  score_b: number
  winner: string | null
  last_reveal: { idx: number; correct: number } | null
  /** lipsă = 'team' (battle-urile vechi) */
  mode?: BattleMode
  /** jocul ales de cine a provocat; lipsă = 'trivia' (battle-urile vechi) */
  game?: BattleGame
}

/**
 * Jocul unui battle, ales de cine provoacă. Toate au întrebări cu 4 variante, aceleași puncte și același timp:
 *   - 'trivia': întrebări despre artiști și festival (implicit, ca battle-urile vechi);
 *   - 'emoji': „Ghicește piesa după emoji” — întrebarea e un rând de emoji, variantele sunt piese;
 *   - 'face': „Ghicește artistul” — o porțiune decupată din fața unui artist din line-up, variantele sunt artiști.
 * Un joc nou se adaugă aici, în BATTLE_GAMES (src/features/battle/games.ts) și în public.battle_games.
 */
export type BattleGame = 'trivia' | 'emoji' | 'face'

/** Ce alege cine provoacă: jocul, numărul de întrebări (3–10) și secundele pe întrebare (5–30). */
export interface BattleSettings {
  total: number
  seconds: number
  /** lipsă = 'trivia' */
  game?: BattleGame
}

/** Cine e de partea cealaltă a unui battle: o echipă (nume, culoare, câți membri) sau un jucător (1 vs 1). */
export interface BattleOpponent {
  /** id-ul echipei sau, la 1 vs 1, al jucătorului */
  id: string
  name: string
  color: string
  size: number
  avatar_url: string | null
}

/**
 * Un battle în care ești acum (așteaptă răspuns sau e în desfășurare), văzut din partea ta.
 * Îl folosesc ChallengeModal (provocările primite) și intrarea automată în battle la accept.
 */
export interface OpenBattle extends Battle {
  /** 'a' = partea ta a provocat, 'b' = partea ta a fost provocată */
  my_side: 'a' | 'b'
  /** doar la 'pending': când expiră provocarea, ora serverului (ISO) */
  expires_at: string | null
  opponent: BattleOpponent
}

/** Un rând din clasament: echipele din festivalul și grupa ta (RLS pe teams), după scor. */
export interface LeaderboardEntry {
  team_id: string
  name: string
  color: string
  score: number
}

/**
 * Un rând din clasamentul zilei: jucătorii din festivalul tău (toate grupele) care au jucat în ziua aceea,
 * după suma punctelor lor din battle-uri (pe echipe și 1 vs 1). Fără poză și fără grupă: doar numele afișat.
 */
export interface DailyLeaderboardEntry {
  /** locul, unic (1, 2, 3, …): la egalitate de puncte câștigă cine are mai multe răspunsuri corecte, apoi cine a ajuns primul la scor */
  rank: number
  user_id: string
  name: string
  points: number
  /** răspunsuri corecte în ziua aceea */
  correct: number
  /** în câte battle-uri a jucat în ziua aceea */
  battles: number
  is_me: boolean
}

/** Un battle pe echipe în desfășurare, pentru proiector: doar numele, culoarea și scorul din battle. */
export interface LiveBattleSummary {
  id: string
  current_q: number
  total_q: number
  a: LeaderboardEntry
  b: LeaderboardEntry
  /** lipsă = 'trivia' */
  game?: BattleGame
}

/** Întrebarea curentă, fără câmpul correct. */
export interface BattleQuestion {
  idx: number
  text: string
  options: string[]
  /** doar la 'face': URL-ul pozei decupate (fișier separat, numit după id-ul întrebării) */
  image?: string | null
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
