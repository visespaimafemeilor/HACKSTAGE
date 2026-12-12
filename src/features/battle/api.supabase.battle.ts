// Battle pe Supabase (RT-01..06): aceleași metode și aceleași erori ca api.mock.battle.ts.
// - logica (provocare, răspuns, punctaj, rundele) prin RPC-urile din supabase/migrations/2026121220*_battle*.sql;
// - citirile pentru realtime (getBattle, getIncomingChallenges) direct din tabelul battles, prin RLS
//   „my battles”: battle-urile echipei tale sau cele 1 vs 1 în care joci. useLiveBattle le re-citește
//   la fiecare eveniment Postgres Changes.
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import { ApiError, type Battle, type BattleGame, type BattleMode, type BattleQuestion, type BattleSettings, type DailyLeaderboardEntry, type LeaderboardEntry, type OpenBattle } from '../../types'
import { avatarUrls } from '../user/api.supabase.user'

export type BattleSupabaseApi = Pick<
  Api,
  | 'challenge'
  | 'challengePlayer'
  | 'respond'
  | 'getQuestion'
  | 'submitAnswer'
  | 'nextQuestion'
  | 'getBattle'
  | 'getIncomingChallenges'
  | 'getOpenBattles'
  | 'getDailyLeaderboard'
  | 'getPublicLeaderboard'
  | 'getPublicLiveBattles'
>

/** Rândul brut din tabelul battles. */
interface BattleRow {
  id: string
  mode: BattleMode
  /** lipsă = 'quiz' */
  game?: BattleGame
  team_a: string | null
  team_b: string | null
  player_a: string | null
  player_b: string | null
  status: Battle['status']
  current_q: number
  total_q: number
  q_seconds: number
  q_ends_at: string | null
  score_a: number
  score_b: number
  winner: string | null
  winner_player: string | null
  last_reveal: Battle['last_reveal']
}

const BATTLE_COLS =
  'id, mode, game, team_a, team_b, player_a, player_b, status, current_q, total_q, q_seconds, q_ends_at, score_a, score_b, winner, winner_player, last_reveal'

/** Același lucru ca battle_json() din SQL: la 1 vs 1, team_a / team_b / winner sunt jucători. */
export function rowToBattle(r: BattleRow): Battle {
  return {
    id: r.id,
    mode: r.mode,
    game: r.game ?? 'quiz',
    team_a: (r.team_a ?? r.player_a)!,
    team_b: (r.team_b ?? r.player_b)!,
    status: r.status,
    current_q: r.current_q,
    total_q: r.total_q,
    q_seconds: r.q_seconds,
    q_ends_at: r.q_ends_at,
    score_a: r.score_a,
    score_b: r.score_b,
    winner: r.winner ?? r.winner_player,
    last_reveal: r.last_reveal,
  }
}

/** Un element din open_battles(): battle_json + my_side, expires_at, opponent (cu avatar_path). */
type OpenBattleRow = Omit<OpenBattle, 'opponent'> & {
  opponent: Omit<OpenBattle['opponent'], 'avatar_url'> & { avatar_path: string | null }
}

export function toOpenBattle(
  { opponent: { avatar_path, ...o }, ...b }: OpenBattleRow,
  urls: Map<string, string> = new Map(),
): OpenBattle {
  const avatar_url = (avatar_path && urls.get(avatar_path)) || null
  return { ...b, mode: b.mode ?? 'team', game: b.game ?? 'quiz', opponent: { ...o, size: Number(o.size), avatar_url } }
}

async function fetchOpenBattles(): Promise<OpenBattle[]> {
  const rows = (await rpc<OpenBattleRow[] | null>('open_battles', {})) ?? []
  const urls = await avatarUrls(rows.map((r) => r.opponent.avatar_path))
  return rows.map((r) => toOpenBattle(r, urls))
}

/** Întrebarea curentă de la battle_question: la poze, `image` e calea din bucket, nu URL-ul. */
type QuestionRow = Omit<BattleQuestion, 'image'> & { image?: string | null }

/** Calea din bucket-ul public artist-faces → URL-ul pozei (fără cerere în plus: e un URL public). */
export function faceImageUrl(path: string): string {
  return supabase().storage.from(FACE_BUCKET).getPublicUrl(path).data.publicUrl
}
export const FACE_BUCKET = 'artist-faces'

/** Parametrii comuni ai provocărilor; p_game doar dacă e ales, ca apelul de quiz să rămână cel de până acum. */
function challengeArgs(s: BattleSettings | undefined) {
  return { p_total: s?.total ?? null, p_seconds: s?.seconds ?? null, ...(s?.game ? { p_game: s.game } : {}) }
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args)
  if (error) throw toApiError(error)
  return data as T
}

export const battleSupabase: BattleSupabaseApi = {
  challenge: (teamId, s) => rpc<Battle>('battle_challenge', { p_team: teamId, ...challengeArgs(s) }),
  challengePlayer: (userId, s) => rpc<Battle>('battle_challenge_player', { p_user: userId, ...challengeArgs(s) }),
  respond: (battleId, accept) => rpc<Battle>('battle_respond', { p_battle: battleId, p_accept: accept }),
  async getQuestion(battleId) {
    const q = await rpc<QuestionRow>('battle_question', { p_battle: battleId })
    return { ...q, kind: q.kind ?? 'quiz', image: q.image ? faceImageUrl(q.image) : null }
  },
  async submitAnswer(battleId, idx, choice) {
    await rpc('submit_answer', { p_battle: battleId, p_idx: idx, p_choice: choice })
    return { ok: true }
  },
  nextQuestion: (battleId) => rpc<Battle>('battle_next', { p_battle: battleId }),

  // ── citiri pentru realtime ────────────────────────────────────────────
  async getBattle(battleId) {
    const { data, error } = await supabase().from('battles').select(BATTLE_COLS).eq('id', battleId).maybeSingle()
    if (error) throw toApiError(error)
    if (!data) throw new ApiError('FORBIDDEN', 'Battle-ul nu există sau nu e al tău.')
    return rowToBattle(data as BattleRow)
  },

  // open_battles(): RLS nu arată profilul unui jucător din afara echipei, deci adversarul vine de la server
  async getIncomingChallenges() {
    return (await fetchOpenBattles()).filter((b) => b.my_side === 'b' && b.status === 'pending')
  },

  getOpenBattles: fetchOpenBattles,

  // clasamentul zilei (20261212230000_daily_leaderboard.sql): tot festivalul, după ora României
  async getDailyLeaderboard(day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ApiError('BAD_INPUT', 'Ziua trebuie să fie YYYY-MM-DD.')
    const rows = await rpc<DailyLeaderboardEntry[] | null>('daily_leaderboard', { p_day: day })
    return (rows ?? []).map((r) => ({
      ...r,
      rank: Number(r.rank),
      points: Number(r.points),
      correct: Number(r.correct),
      battles: Number(r.battles),
    }))
  },

  // ── proiector: funcții security definer apelabile și de anon (20261212210100_public_leaderboard.sql) ──
  async getPublicLeaderboard(festival, ageGroup) {
    const rows = await rpc<LeaderboardEntry[] | null>('public_leaderboard', { p_festival: festival, p_age_group: ageGroup })
    return (rows ?? []).map((r) => ({ ...r, score: Number(r.score) }))
  },

  async getPublicLiveBattles(festival, ageGroup) {
    type Row = {
      id: string; current_q: number; total_q: number
      a_id: string; a_name: string; a_color: string; a_score: number
      b_id: string; b_name: string; b_color: string; b_score: number
      game?: BattleGame | null
    }
    const rows = await rpc<Row[] | null>('public_live_battles', { p_festival: festival, p_age_group: ageGroup })
    return (rows ?? []).map((r) => ({
      id: r.id,
      current_q: r.current_q,
      total_q: r.total_q,
      a: { team_id: r.a_id, name: r.a_name, color: r.a_color, score: Number(r.a_score) },
      b: { team_id: r.b_id, name: r.b_name, color: r.b_color, score: Number(r.b_score) },
      game: r.game ?? 'quiz',
    }))
  },
}
