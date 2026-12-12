// Hook-urile realtime pentru battle-uri și clasament (RT-06). Doar livrarea evenimentelor: la fiecare
// semnal re-citesc prin api; logica jocului (cine avansează, scorul) rămâne în useBattle / pe server.

import { useMemo } from 'react'
import type { LiveTopic } from '../../lib/realtime'
import { useLive } from '../../lib/useLive'
import { api } from '../../services/api'
import type { Battle, FestivalId, LeaderboardEntry, OpenBattle } from '../../types'

const STATUS_RANK: Record<Battle['status'], number> = { pending: 0, active: 1, declined: 2, finished: 2 }

/**
 * Battle-urile doar avansează (pending -> active -> rundele -> finished). Când două citiri se întrec
 * (evenimentul și răspunsul la nextQuestion), o păstrăm pe cea mai avansată, ca ecranul să nu sară înapoi.
 */
export function newerBattle(prev: Battle | null, next: Battle | null): Battle | null {
  if (!prev || !next || prev.id !== next.id) return next
  const key = (b: Battle) => [
    STATUS_RANK[b.status],
    b.current_q,
    b.q_ends_at ? new Date(b.q_ends_at).getTime() : 0,
    b.last_reveal ? b.last_reveal.idx + 1 : 0,
    b.score_a + b.score_b,
  ]
  const a = key(prev)
  const b = key(next)
  for (let i = 0; i < a.length; i++) {
    if (b[i] !== a[i]) return b[i] > a[i] ? next : prev
  }
  return next
}

/** Rândul unui battle, live: ascultă battles filtrat pe id. */
export function useLiveBattle(battleId: string | null) {
  const topics = useMemo<LiveTopic[]>(
    () => (battleId ? [{ table: 'battles', event: 'UPDATE', filter: `id=eq.${battleId}` }] : []),
    [battleId],
  )
  return useLive<Battle | null>(
    battleId ? `battle:${battleId}` : null,
    topics,
    () => api.getBattle(battleId as string),
    null,
    newerBattle,
  )
}

/**
 * Battle-urile în care sunt acum (pending / active), din partea mea: echipa mea (team_a / team_b) sau eu
 * la 1 vs 1 (player_a / player_b). Live pe battles, cu polling la 2 s dacă websocket-ul nu merge.
 * userId fără teamId = fără echipă, doar 1 vs 1.
 */
export function useOpenBattles(teamId: string | null, userId: string | null) {
  const topics = useMemo<LiveTopic[]>(() => {
    const t: LiveTopic[] = []
    if (teamId) {
      t.push({ table: 'battles', event: '*', filter: `team_a=eq.${teamId}` })
      t.push({ table: 'battles', event: '*', filter: `team_b=eq.${teamId}` })
    }
    if (userId) {
      t.push({ table: 'battles', event: '*', filter: `player_a=eq.${userId}` })
      t.push({ table: 'battles', event: '*', filter: `player_b=eq.${userId}` })
    }
    return t
  }, [teamId, userId])
  const key = userId ? `open-battles:${userId}:${teamId ?? '-'}` : null
  const res = useLive<OpenBattle[]>(key, topics, () => api.getOpenBattles(), [])
  return { battles: res.data, loading: res.loading, error: res.error, transport: res.transport, refresh: res.refresh }
}

/**
 * Provocările primite: unde echipa mea e team_b sau, la 1 vs 1, eu sunt cel provocat, și care încă
 * așteaptă. `challenge` = cea mai recentă, pentru ChallengeModal; `challenges` = toate.
 */
export function useIncomingChallenge(teamId: string | null, userId: string | null = null) {
  const res = useOpenBattles(teamId, userId)
  const challenges = useMemo(() => res.battles.filter((b) => b.my_side === 'b' && b.status === 'pending'), [res.battles])
  return { challenge: challenges[0] ?? null, challenges, loading: res.loading, error: res.error, transport: res.transport }
}

/** Clasamentul: echipele din festival (RLS: doar grupa ta), după scor. Orice insert / update pe teams. */
export function useLeaderboard(festival: FestivalId | null) {
  const topics = useMemo<LiveTopic[]>(
    () => (festival ? [{ table: 'teams', event: '*', filter: `festival_id=eq.${festival}` }] : []),
    [festival],
  )
  const res = useLive<LeaderboardEntry[]>(festival ? `leaderboard:${festival}` : null, topics, () => api.getLeaderboard(), [])
  return { entries: res.data, loading: res.loading, error: res.error, transport: res.transport }
}
