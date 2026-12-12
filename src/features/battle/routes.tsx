import type { AppRoute } from '../../routes'
import { BattleScreen } from './BattleScreen'

export const battleRoutes: AppRoute[] = [{ path: '/battle', element: <BattleScreen /> }]
