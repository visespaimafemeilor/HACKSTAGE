// Contract 2/4: interfața de servicii. UI-ul apelează DOAR `api`, niciodată Supabase direct.
// Implementarea se alege din VITE_USE_MOCKS (mock = JSON local, real = Supabase).

import type {
  AgeGroup,
  Battle,
  BattleQuestion,
  BattleSettings,
  ClaimTicketRequest,
  MemberPosition,
  AddFriendResult,
  Friend,
  FriendRequest,
  FriendStatus,
  FestivalId,
  DailyLeaderboardEntry,
  LeaderboardEntry,
  LiveBattleSummary,
  OpenBattle,
  Profile,
  ProfilePatch,
  QueueDensity,
  Team,
  TeamInvite,
  TeamMatchProposal,
  NearbyTeam,
  TeamMessage,
  TeammateProfile,
  TeamMessageInput,
  TeamMarker,
  PlayerMarker,
  TonightCrowd,
} from '../types'
import { mockApi } from './api.mock'
import { supabaseApi } from './api.supabase'

export type Unsubscribe = () => void

export interface Api {
  // ── utilizator / sesiune ────────────────────────────────────────────
  /** Profilul sesiunii curente sau null dacă nu a trecut prin onboarding. */
  getSession(): Promise<Profile | null>
  /** Verifică biletul (HMAC), calculează grupa, creează profilul. */
  claimTicket(req: ClaimTicketRequest): Promise<Profile>
  /**
   * Reintrare cu un bilet care are deja cont (alt telefon, browser șters, PWA reinstalată):
   * verifică biletul și intri direct în profilul lui, fără întrebările de la onboarding.
   * null = biletul n-are încă cont, deci urmează onboarding-ul.
   */
  resumeTicket(ticket: string): Promise<Profile | null>
  /** Doar display_name, artists, is_ghost. */
  updateProfile(patch: ProfilePatch): Promise<Profile>
  /** Poza de profil (opțională). Clientul o micșorează înainte (JPEG pătrat, max 256 px). */
  setAvatar(image: Blob): Promise<Profile>
  removeAvatar(): Promise<Profile>
  signOut(): Promise<void>

  // ── hartă (FE-05/06, BE-05) ─────────────────────────────────────────
  joinQueue(queueId: string, x: number, y: number): Promise<{ ok: true }>
  getQueueDensity(): Promise<QueueDensity[]>
  getTeamMarkers(): Promise<TeamMarker[]>
  /** Jucătorii fără echipă din grupa ta, la coada în care stau (nu poziția exactă). Gol pentru 14–15. */
  getPlayerMarkers(): Promise<PlayerMarker[]>
  /** Eu + colegii de echipă (fără ghost); [] pentru 14–15. Doar ce permite RLS-ul de pe positions. */
  getTeammatePositions(): Promise<MemberPosition[]>

  // ── sondajul „Pe cine vrei să vezi diseară?” ────────────────────────
  /** Concertele de azi din festivalul tău, cu aglomerarea estimată. null dacă festivalul nu are program. */
  getTonightCrowd(): Promise<TonightCrowd | null>
  /** 1–3 artiști care cântă azi (altfel BAD_INPUT); revotul înlocuiește votul de azi. Întoarce rezultatele. */
  voteTonight(artistIds: string[]): Promise<TonightCrowd>

  // ── echipă (FE-07, BE-06) ───────────────────────────────────────────
  /** Echipă nouă cu oameni din coada ta: o propunere pe care toți trebuie s-o accepte; null dacă nu e nimeni liber. */
  findTeam(name: string): Promise<TeamMatchProposal | null>
  /** Echipele din jur în care poți cere să intri: întâi cele de la coada ta, apoi cele mai apropiate. */
  nearbyTeams(): Promise<NearbyTeam[]>
  /** Cererea de a intra într-o echipă aleasă din nearbyTeams; intri după ce accepți propunerea. */
  requestJoinTeam(teamId: string): Promise<TeamMatchProposal>
  /** Propunerile active ale utilizatorului, inclusiv răspunsurile celorlalți candidați. */
  getMatchProposals(): Promise<TeamMatchProposal[]>
  /** Acceptarea întoarce Team doar când grupul este complet; null înseamnă încă în așteptare/refuzat. */
  respondMatchProposal(proposalId: string, accept: boolean): Promise<Team | null>
  getMyTeam(): Promise<Team | null>
  /** Chatul echipei mele: ultimele 100 de mesaje din 24 de ore, de la cel mai vechi; [] fără echipă. */
  getTeamMessages(): Promise<TeamMessage[]>
  /** Trimite în chatul echipei. La 14–15 ani doar mesaje rapide. */
  sendTeamMessage(input: TeamMessageInput): Promise<TeamMessage>
  leaveTeam(): Promise<void>
  /** Redenumește echipa curentă pentru toți membrii ei. */
  renameTeam(name: string): Promise<Team>
  reportUser(userId: string, reason: string): Promise<void>
  onTeam(cb: (team: Team | null) => void): Unsubscribe

  // ── prieteni și echipe din prieteni ─────────────────────────────────
  /** Codul tău scurt (ex. QU-7K3F), pe care îl dai prietenilor ca să te adauge. */
  getFriendCode(): Promise<string>
  getFriends(): Promise<Friend[]>
  /**
   * Trimite o cerere de prietenie după cod; celălalt o acceptă sau o refuză (respondFriendRequest).
   * 'friends' dacă ți-a trimis și el una. Doar din același festival și aceeași grupă de vârstă, altfel FORBIDDEN.
   */
  addFriend(code: string): Promise<AddFriendResult>
  removeFriend(userId: string): Promise<void>
  /** Profilul unui coleg din echipa ta; FORBIDDEN dacă nu e (sau nu mai e) în echipa ta. */
  getTeammateProfile(userId: string): Promise<TeammateProfile>
  /** Cerere de prietenie către un coleg de echipă; 'friends' dacă ți-a trimis și el una. */
  sendFriendRequest(userId: string): Promise<FriendStatus>
  /** Cererile primite, încă fără răspuns. */
  getFriendRequests(): Promise<FriendRequest[]>
  /** Accept = deveniți prieteni; refuz = cererea dispare, fără ca celălalt să afle. */
  respondFriendRequest(userId: string, accept: boolean): Promise<FriendStatus>
  /** Mesajele private cu un prieten (ultimele 7 zile); le marchează ca citite. FORBIDDEN dacă nu e prieten. */
  getDirectMessages(friendId: string): Promise<TeamMessage[]>
  /** Mesaj privat către un prieten; aceleași reguli ca la chatul de echipă. */
  sendDirectMessage(friendId: string, input: TeamMessageInput): Promise<TeamMessage>
  /** Echipă nouă cu tine ca singur membru; matching-ul nu adaugă străini în ea. */
  createTeam(name: string): Promise<Team>
  /** Invită un prieten în echipa ta; TEAM_FULL dacă membrii + invitațiile ar trece de 6. */
  inviteToTeam(userId: string): Promise<Team>
  getInvites(): Promise<TeamInvite[]>
  /** Accept = intri în echipă (dacă mai e loc); refuz = invitația dispare. */
  respondInvite(teamId: string, accept: boolean): Promise<Team | null>

  // ── battle (RT-01..06) ──────────────────────────────────────────────
  /** `settings`: câte întrebări și câte secunde pe întrebare (implicit 5 × 15); în afara limitelor -> BAD_INPUT. */
  challenge(teamId: string, settings?: BattleSettings): Promise<Battle>
  /** 1 vs 1: oricine (și cu echipă) poate provoca un jucător din festivalul și grupa lui, altfel FORBIDDEN. */
  challengePlayer(userId: string, settings?: BattleSettings): Promise<Battle>
  respond(battleId: string, accept: boolean): Promise<Battle>
  getQuestion(battleId: string): Promise<BattleQuestion>
  submitAnswer(battleId: string, idx: number, choice: number): Promise<{ ok: true }>
  /** Avansează (idempotent) când a expirat timpul sau când au răspuns toți oamenii din battle. */
  nextQuestion(battleId: string): Promise<Battle>

  // ── citiri pentru realtime (RT-06): hook-urile le refac la fiecare eveniment ──
  /** Battle-ul, doar citit (nu avansează nimic). FORBIDDEN dacă nu e al echipei tale. */
  getBattle(battleId: string): Promise<Battle>
  /** Provocările care așteaptă răspuns: unde echipa ta e team_b sau, la 1 vs 1, tu ești cel provocat. */
  getIncomingChallenges(): Promise<OpenBattle[]>
  /**
   * Battle-urile în care ești acum (pending sau active), din partea ta, cu adversarul (nume, culoare) și,
   * la pending, ora de expirare. Provocările expirate trec în 'declined'. Doar din grupa ta.
   */
  getOpenBattles(): Promise<OpenBattle[]>
  /** Echipele din festivalul și grupa ta, după scor (descrescător). */
  getLeaderboard(): Promise<LeaderboardEntry[]>
  /**
   * Clasamentul zilei (ziua după ora României, YYYY-MM-DD): jucătorii din festivalul tău, din toate grupele, care
   * au jucat în ziua aceea, după puncte. Primii 50 plus rândul tău, dacă ești mai jos. Fără boți. Doar cu cont.
   */
  getDailyLeaderboard(day: string): Promise<DailyLeaderboardEntry[]>

  // ── proiector (RT-07): fără login, deci fără RLS pe grupă; doar date publice ──
  /** Clasamentul unei grupe: doar team_id, name, color, score. Merge și fără sesiune. */
  getPublicLeaderboard(festival: FestivalId, ageGroup: AgeGroup): Promise<LeaderboardEntry[]>
  /** Battle-urile pe echipe în desfășurare acum, cu scorul lor. Merge și fără sesiune. */
  getPublicLiveBattles(festival: FestivalId, ageGroup: AgeGroup): Promise<LiveBattleSummary[]>
}

const useMocks = import.meta.env.VITE_USE_MOCKS !== 'false'

export const api: Api = useMocks ? mockApi : supabaseApi
