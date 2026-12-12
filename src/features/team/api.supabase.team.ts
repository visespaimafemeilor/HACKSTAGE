// Echipa pe Supabase (BE-06): matching, propuneri și acceptare prin RPC-uri.
// Aceleași tipuri și erori ca api.mock.team.ts
// (NOT_IN_QUEUE, ALREADY_IN_TEAM, FORBIDDEN pentru ghost, UNAUTHENTICATED).
// getMyTeam prin RPC-ul get_my_team (20261212180000_realtime.sql), getLeaderboard citește teams prin RLS,
// reportUser scrie în reports prin politica „report as me”; prietenii și echipele de prieteni prin RPC-urile
// din 20261212210300_friends.sql (aceleași reguli ca mock-ul: aceeași grupă, max 6 cu invitațiile).
import { supabase } from '../../lib/supabase'
import { toApiError } from '../../services/supabase-errors'
import type { Api, Unsubscribe } from '../../services/api'
import {
  ApiError,
  type AddFriendResult,
  type Friend,
  type LeaderboardEntry,
  type Team,
  type TeamInvite,
  type TeamMatchProposal,
  type NearbyTeam,
} from '../../types'

export type TeamSupabaseApi = Pick<
  Api,
  | 'findTeam'
  | 'nearbyTeams'
  | 'requestJoinTeam'
  | 'getMatchProposals'
  | 'respondMatchProposal'
  | 'getMyTeam'
  | 'leaveTeam'
  | 'renameTeam'
  | 'reportUser'
  | 'onTeam'
  | 'getFriendCode'
  | 'getFriends'
  | 'addFriend'
  | 'removeFriend'
  | 'createTeam'
  | 'inviteToTeam'
  | 'getInvites'
  | 'respondInvite'
  | 'getLeaderboard'
>

async function requireUid(): Promise<string> {
  const { data } = await supabase().auth.getSession()
  const uid = data.session?.user.id
  if (!uid) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return uid
}

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args)
  if (error) throw toApiError(error)
  return data as T
}

async function fetchMyTeam(): Promise<Team | null> {
  const { data, error } = await supabase().rpc('get_my_team')
  if (error) throw toApiError(error)
  return requestIcebreaker(toTeam(data))
}

// Echipele pentru care am cerut deja icebreaker-ul în sesiunea asta (o singură cerere per echipă).
const icebreakerRequested = new Set<string>()

/**
 * Dacă echipa n-are încă icebreaker, cere-l de la Edge Function icebreaker (PA-03), fără să aștepți.
 * Funcția îl generează (LLM, cu template de rezervă) și îl salvează în teams.icebreaker; update-ul pe
 * rândul din teams ajunge la toți membrii prin realtime (useTeam), deci nu folosim răspunsul aici.
 * Dacă mai mulți membri cer în același timp, serverul păstrează primul text (cache în teams.icebreaker).
 */
function requestIcebreaker(team: Team | null): Team | null {
  if (team && !team.icebreaker && !icebreakerRequested.has(team.id)) {
    icebreakerRequested.add(team.id)
    supabase()
      .functions.invoke('icebreaker', { body: { teamId: team.id } })
      .then(({ error }) => {
        // la eroare se poate încerca din nou la următoarea citire a echipei
        if (error) icebreakerRequested.delete(team.id)
      })
  }
  return team
}

/** Normalizează jsonb-ul întors de server la forma Team (câmpurile lipsă primesc valorile implicite). */
export function toTeam(raw: unknown): Team | null {
  if (raw == null) return null
  const t = raw as Partial<Team>
  return {
    id: String(t.id),
    name: String(t.name),
    color: String(t.color),
    queue_id: String(t.queue_id),
    age_group: t.age_group as Team['age_group'],
    score: Number(t.score ?? 0),
    icebreaker: t.icebreaker ?? null,
    members: (t.members ?? []).map((m) => ({ user_id: String(m.user_id), display_name: String(m.display_name) })),
    common_artists: (t.common_artists ?? []).map(String),
    origin: t.origin ?? 'matching',
    pending_invites: (t.pending_invites ?? []).map((m) => ({
      user_id: String(m.user_id),
      display_name: String(m.display_name),
    })),
  }
}

function toMatchProposal(raw: unknown): TeamMatchProposal | null {
  if (raw == null) return null
  const proposal = raw as Partial<TeamMatchProposal>
  return {
    id: String(proposal.id),
    team_name: String(proposal.team_name),
    color: String(proposal.color),
    queue_id: String(proposal.queue_id),
    age_group: proposal.age_group as TeamMatchProposal['age_group'],
    created_by: String(proposal.created_by),
    created_by_name: String(proposal.created_by_name),
    members: (proposal.members ?? []).map((member) => ({
      user_id: String(member.user_id),
      display_name: String(member.display_name),
      status: member.status === 'accepted' ? 'accepted' : 'pending',
    })),
  }
}

export const teamSupabase: TeamSupabaseApi = {
  async findTeam(name) {
    const { data, error } = await supabase().rpc('match_queue', { p_name: name })
    if (error) throw toApiError(error)
    return toMatchProposal(data)
  },

  async nearbyTeams() {
    return (await rpc<NearbyTeam[] | null>('nearby_teams')) ?? []
  },

  async requestJoinTeam(teamId) {
    return toMatchProposal(await rpc('request_join_team', { p_team: teamId }))!
  },

  async getMatchProposals() {
    const proposals = await rpc<unknown[] | null>('get_match_proposals')
    return (proposals ?? []).map((proposal) => toMatchProposal(proposal)!)
  },

  async respondMatchProposal(proposalId, accept) {
    return requestIcebreaker(toTeam(await rpc('respond_match_proposal', { p_proposal: proposalId, p_accept: accept })))
  },

  async getMyTeam() {
    return fetchMyTeam()
  },

  async leaveTeam() {
    const { error } = await supabase().rpc('leave_team')
    if (error) throw toApiError(error)
  },

  async renameTeam(name) {
    return toTeam(await rpc('rename_team', { p_name: name }))!
  },

  // Insert direct în reports: politica „report as me” (20261212160000_rls.sql) cere ca cel raportat să fie
  // colegul tău de echipă, iar reporter vine din default (auth.uid()). Fără select pe reports, deci fără
  // returning (insert-ul din supabase-js nu cere rândul înapoi).
  async reportUser(userId: string, reason: string) {
    const text = reason.trim().slice(0, 500)
    if (!text) throw new ApiError('BAD_INPUT', 'Alege un motiv.')
    const uid = await requireUid()
    if (userId === uid) throw new ApiError('BAD_INPUT', 'Poți raporta doar un coleg din echipa ta.')
    const sb = supabase()
    const { data: teamId, error: teamError } = await sb.rpc('my_team')
    if (teamError) throw toApiError(teamError)
    if (!teamId) throw new ApiError('BAD_INPUT', 'Poți raporta doar un coleg din echipa ta.')
    const { error } = await sb.from('reports').insert({ reported_user: userId, team_id: teamId as string, reason: text })
    if (error) {
      // 42501 aici = politica a refuzat rândul (nu e colegul tău), nu o sesiune expirată
      if (error.code === '42501' && /row-level security/i.test(error.message)) {
        throw new ApiError('BAD_INPUT', 'Poți raporta doar un coleg din echipa ta.')
      }
      throw toApiError(error)
    }
  },

  onTeam(cb: (team: Team | null) => void): Unsubscribe {
    let active = true
    let previous = ''
    const tick = async () => {
      try {
        const team = await fetchMyTeam()
        if (!active) return
        const serialized = JSON.stringify(team)
        if (serialized !== previous) {
          previous = serialized
          cb(team)
        }
      } catch {
        // Polling continues; a future request can recover from a transient/session error.
      }
    }

    void tick()
    const timer = setInterval(tick, 4000)
    return () => {
      active = false
      clearInterval(timer)
    }
  },

  // ── prieteni și echipe de prieteni: RPC-urile din 20261212210300_friends.sql ──
  // Codul vine de la server (friend_code), ca add_friend să găsească exact același cod.
  getFriendCode: () => rpc<string>('my_friend_code'),
  getFriends: async () => (await rpc<Friend[] | null>('get_friends')) ?? [],
  addFriend: (code) => rpc<AddFriendResult>('add_friend', { p_code: code }),
  async removeFriend(userId) {
    await rpc('remove_friend', { p_user: userId })
  },
  // tu singur în echipă: icebreaker-ul se cere când intră și alții (la următoarea citire a echipei)
  async createTeam(name) {
    return toTeam(await rpc('create_team', { p_name: name }))!
  },
  async inviteToTeam(userId) {
    return toTeam(await rpc('invite_to_team', { p_user: userId }))!
  },
  getInvites: async () => (await rpc<TeamInvite[] | null>('get_invites')) ?? [],
  async respondInvite(teamId, accept) {
    return requestIcebreaker(toTeam(await rpc('respond_invite', { p_team: teamId, p_accept: accept })))
  },

  // RLS „teams same group”: doar echipele din festivalul și grupa ta
  async getLeaderboard() {
    const { data, error } = await supabase()
      .from('teams')
      .select('id, name, color, score')
      .order('score', { ascending: false })
      .order('name')
      .limit(50)
    if (error) throw toApiError(error)
    return (data ?? []).map(
      (t): LeaderboardEntry => ({ team_id: t.id as string, name: t.name as string, color: t.color as string, score: Number(t.score) }),
    )
  },
}
