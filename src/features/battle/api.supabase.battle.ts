// Battle pe Supabase (RT-01..06): aceleași metode și aceleași erori ca api.mock.battle.ts, prin
// RPC-urile din supabase/migrations/20261212150*_battle*.sql. Plus Realtime: rândul din `battles`
// vine imediat ce se schimbă (acceptare, rundă nouă, final), iar polling-ul din useBattle rămâne plasă
// de siguranță.
//
// Battle-ul pe echipe cere ca echipa să existe în baza de date (my_team()). Cât timp ecranul Echipă e
// încă pe mock, pe server merge doar 1 vs 1; pe echipe primești FORBIDDEN „Ai nevoie de o echipă”.

import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import type { Battle, BattleMode, BattleQuestion } from '../../types'

export type BattleSupabaseApi = Pick<
  Api,
  'challenge' | 'challengePlayer' | 'respond' | 'getQuestion' | 'submitAnswer' | 'nextQuestion' | 'onBattle'
>

/** Rândul brut din tabela battles (ce trimite Realtime). */
interface BattleRow {
  id: string
  mode: BattleMode
  team_a: string | null
  team_b: string | null
  player_a: string | null
  player_b: string | null
  status: Battle['status']
  current_q: number
  total_q: number
  q_ends_at: string | null
  score_a: number
  score_b: number
  winner: string | null
  winner_player: string | null
  last_reveal: Battle['last_reveal']
}

/** Același lucru ca battle_json() din SQL: la 1 vs 1, team_a / team_b / winner sunt jucători. */
export function rowToBattle(r: BattleRow): Battle {
  return {
    id: r.id,
    mode: r.mode,
    team_a: (r.team_a ?? r.player_a)!,
    team_b: (r.team_b ?? r.player_b)!,
    status: r.status,
    current_q: r.current_q,
    total_q: r.total_q,
    q_ends_at: r.q_ends_at,
    score_a: r.score_a,
    score_b: r.score_b,
    winner: r.winner ?? r.winner_player,
    last_reveal: r.last_reveal,
  }
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args)
  if (error) throw toApiError(error)
  return data as T
}

export const battleSupabase: BattleSupabaseApi = {
  challenge: (teamId) => rpc<Battle>('battle_challenge', { p_team: teamId }),
  challengePlayer: (userId) => rpc<Battle>('battle_challenge_player', { p_user: userId }),
  respond: (battleId, accept) => rpc<Battle>('battle_respond', { p_battle: battleId, p_accept: accept }),
  getQuestion: (battleId) => rpc<BattleQuestion>('battle_question', { p_battle: battleId }),
  async submitAnswer(battleId, idx, choice) {
    await rpc('submit_answer', { p_battle: battleId, p_idx: idx, p_choice: choice })
    return { ok: true }
  },
  nextQuestion: (battleId) => rpc<Battle>('battle_next', { p_battle: battleId }),

  onBattle(battleId, cb) {
    // RLS „my battles” se aplică și aici: primești update-uri doar pentru battle-urile tale
    const channel = supabase()
      // nume unic per abonament: supabase-js refolosește canalele cu același nume, iar două ecrane
      // (sau un re-mount rapid) care se abonează la același battle s-ar bloca unul pe altul
      .channel(`battle:${battleId}:${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'battles', filter: `id=eq.${battleId}` },
        (payload) => cb(rowToBattle(payload.new as BattleRow)),
      )
      .subscribe()
    return () => {
      void supabase().removeChannel(channel)
    }
  },
}
