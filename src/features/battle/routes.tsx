import type { AppRoute } from '../../routes'
import { BattleScreen } from './BattleScreen'
import { DailyLeaderboardScreen } from './DailyLeaderboard'

export const battleRoutes: AppRoute[] = [
  { path: '/battle', element: <BattleScreen /> },
  { path: '/battle/azi', element: <DailyLeaderboardScreen /> },
]
