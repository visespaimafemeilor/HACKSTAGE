// Jocurile de battle dintre care alege cine provoacă (public.battle_games pe server).
// Un joc nou: id-ul în BattleGame (src/types.ts), un rând aici, un rând în public.battle_games și
// întrebările lui în src/data/games/<id>.json (npm run seed:questions le pune în baza de date).

import type { Battle, BattleGame } from '../../types'

export interface BattleGameInfo {
  id: BattleGame
  /** numele scurt, pe butonul de alegere */
  label: string
  /** numele întreg, în provocare și în battle */
  name: string
  /** o propoziție: ce faci în jocul ăsta */
  description: string
  /** ce scrie deasupra întrebării */
  prompt: string
  emoji: string
}

export const BATTLE_GAMES: readonly BattleGameInfo[] = [
  {
    id: 'trivia',
    label: 'Trivia',
    name: 'Trivia',
    description: 'Întrebări despre artiștii din line-up și despre festival.',
    prompt: 'Întrebarea',
    emoji: '🧠',
  },
  {
    id: 'emoji',
    label: 'Emoji',
    name: 'Ghicește piesa după emoji',
    description: 'Vezi un rând de emoji și alegi piesa pe care o ascund, din artiștii din line-up.',
    prompt: 'Ce piesă e asta?',
    emoji: '🎵',
  },
  {
    id: 'face',
    label: 'Poze',
    name: 'Ghicește artistul',
    description: 'Vezi o porțiune din fața unui artist din line-up și alegi cine e.',
    prompt: 'Cine e artistul din poză?',
    emoji: '📸',
  },
]

export const DEFAULT_GAME: BattleGame = 'trivia'

export const isBattleGame = (g: unknown): g is BattleGame => BATTLE_GAMES.some((x) => x.id === g)

/** Jocul unui battle (battle-urile vechi n-au `game`: trivia). */
export function battleGame(b: Pick<Battle, 'game'> | BattleGame | null | undefined): BattleGameInfo {
  const id = typeof b === 'string' ? b : b?.game
  return BATTLE_GAMES.find((x) => x.id === id) ?? BATTLE_GAMES[0]
}
