import type { AppRoute } from '../../routes'
import { DirectChatScreen } from './DirectChatScreen'
import { TeamScreen } from './TeamScreen'

export const teamRoutes: AppRoute[] = [
  { path: '/team', element: <TeamScreen /> },
  { path: '/friends/:userId', element: <DirectChatScreen /> },
]
