// Contract 2/4: interfața de servicii. UI-ul apelează DOAR `api`, niciodată Supabase direct.
// Implementarea se alege din VITE_USE_MOCKS (mock = JSON local, real = Supabase).

import type {
  Battle,
  BattleQuestion,
  ClaimTicketRequest,
  Profile,
  ProfilePatch,
  QueueDensity,
  Team,
  TeamMarker,
} from '../types'
import { mockApi } from './api.mock'

export type Unsubscribe = () => void

export interface Api {
  // ── utilizator / sesiune ────────────────────────────────────────────
  /** Profilul sesiunii curente sau null dacă nu a trecut prin onboarding. */
  getSession(): Promise<Profile | null>
  /** Verifică biletul (HMAC), calculează grupa, creează profilul. */
  claimTicket(req: ClaimTicketRequest): Promise<Profile>
  /** Doar display_name, artists, is_ghost. */
  updateProfile(patch: ProfilePatch): Promise<Profile>
  signOut(): Promise<void>

  // ── hartă (FE-05/06, BE-05) ─────────────────────────────────────────
  joinQueue(queueId: string, x: number, y: number): Promise<{ ok: true }>
  getQueueDensity(): Promise<QueueDensity[]>
  getTeamMarkers(): Promise<TeamMarker[]>

  // ── echipă (FE-07, BE-06) ───────────────────────────────────────────
  findTeam(): Promise<Team | null>
  getMyTeam(): Promise<Team | null>
  leaveTeam(): Promise<void>
  reportUser(userId: string, reason: string): Promise<void>
  onTeam(cb: (team: Team | null) => void): Unsubscribe

  // ── battle (RT-01..06) ──────────────────────────────────────────────
  challenge(teamId: string): Promise<Battle>
  respond(battleId: string, accept: boolean): Promise<Battle>
  getQuestion(battleId: string): Promise<BattleQuestion>
  submitAnswer(battleId: string, idx: number, choice: number): Promise<{ ok: true }>
  nextQuestion(battleId: string): Promise<Battle>
}

const useMocks = import.meta.env.VITE_USE_MOCKS !== 'false'

if (!useMocks) {
  console.warn('[api] VITE_USE_MOCKS=false, dar api.supabase.ts nu există încă (BE-08). Folosesc mock.')
}

export const api: Api = mockApi
