import { describe, expect, it } from 'vitest'
import { rowToBattle } from './api.supabase.battle'

const base = {
  id: 'b1', status: 'finished' as const, current_q: 4, total_q: 5, q_seconds: 15, q_ends_at: null,
  score_a: 833, score_b: 0, last_reveal: { idx: 4, correct: 1 },
}

describe('rowToBattle (rândul din Realtime → Battle din contract)', () => {
  it('pe echipe: păstrează echipele și câștigătorul', () => {
    const b = rowToBattle({ ...base, mode: 'team', team_a: 'tA', team_b: 'tB', player_a: null, player_b: null, winner: 'tA', winner_player: null })
    expect([b.mode, b.team_a, b.team_b, b.winner]).toEqual(['team', 'tA', 'tB', 'tA'])
  })

  it('1 vs 1: team_a / team_b / winner devin id-urile jucătorilor, ca battle_json() din SQL', () => {
    const b = rowToBattle({ ...base, mode: 'solo', team_a: null, team_b: null, player_a: 'uA', player_b: 'uB', winner: null, winner_player: 'uA' })
    expect([b.mode, b.team_a, b.team_b, b.winner]).toEqual(['solo', 'uA', 'uB', 'uA'])
  })
})
