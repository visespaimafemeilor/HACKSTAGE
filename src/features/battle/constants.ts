// Regulile de timp ale battle-ului, comune pentru ecran și mock (pe server sunt în battle-next).

import type { Battle, BattleGame, BattleSettings } from '../../types'

/** valorile implicite, dacă cine provoacă nu alege altceva */
export const TOTAL_QUESTIONS = 5
/** cât durează o întrebare, implicit */
export const QUESTION_SECONDS = 15
/** ce poate alege cine provoacă (limitele de pe server: 3–10 întrebări, 5–30 s; battle_check_settings) */
export const QUESTION_COUNT_OPTIONS = [3, 5, 7, 10] as const
export const QUESTION_SECONDS_OPTIONS = [10, 15, 20, 30] as const
export const MIN_QUESTIONS = 3
export const MAX_QUESTIONS = 10
export const MIN_SECONDS = 5
export const MAX_SECONDS = 30
export const DEFAULT_SETTINGS: BattleSettings = { total: TOTAL_QUESTIONS, seconds: QUESTION_SECONDS }

/** Jocurile din battle: Quiz rămâne implicit; Poze = „Ghicește artistul” (battles.game pe server). */
export const GAME_OPTIONS = ['quiz', 'face'] as const satisfies readonly BattleGame[]
export const DEFAULT_GAME: BattleGame = 'quiz'
export const GAME_LABELS: Record<BattleGame, string> = { quiz: 'Quiz', face: 'Poze' }
/** Jocul unui battle (battle-urile vechi n-au game: quiz). */
export const battleGame = (b: { game?: BattleGame } | null | undefined): BattleGame => b?.game ?? DEFAULT_GAME

/** Câte secunde are o întrebare în battle-ul ăsta (battle-urile vechi n-au q_seconds: 15). */
export const questionSeconds = (b: Pick<Battle, 'q_seconds'> | null | undefined) => b?.q_seconds ?? QUESTION_SECONDS
/** cât stă pe ecran răspunsul corect înainte de următoarea întrebare */
export const REVEAL_SECONDS = 3
/** după cât timp expiră o provocare fără răspuns (battle_pending_seconds() pe server) */
export const PENDING_SECONDS = 60
