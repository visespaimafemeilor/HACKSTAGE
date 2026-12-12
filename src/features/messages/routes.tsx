import type { AppRoute } from '../../routes'
import { DirectChatScreen } from '../team/DirectChatScreen'
import { GroupChatScreen } from './GroupChatScreen'
import { MessagesScreen } from './MessagesScreen'

export const messagesRoutes: AppRoute[] = [
  { path: '/messages', element: <MessagesScreen /> },
  { path: '/messages/team', element: <GroupChatScreen /> },
  { path: '/messages/:userId', element: <DirectChatScreen /> },
]
