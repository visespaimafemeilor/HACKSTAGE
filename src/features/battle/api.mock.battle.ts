// Mock pentru battle (RT-01), cu adversar simulat.

import type { Api } from '../../services/api'
import { notImplemented } from '../../services/mock-utils'

export type BattleApi = Pick<Api, 'challenge' | 'respond' | 'getQuestion' | 'submitAnswer' | 'nextQuestion'>

export const battleMock: BattleApi = {
  challenge: notImplemented('challenge'),
  respond: notImplemented('respond'),
  getQuestion: notImplemented('getQuestion'),
  submitAnswer: notImplemented('submitAnswer'),
  nextQuestion: notImplemented('nextQuestion'),
}
