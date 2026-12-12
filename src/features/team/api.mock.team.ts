// Mock pentru echipe (FE-07). Profilul curent: currentProfile() din features/user/api.mock.user.

import type { Api } from '../../services/api'
import { notImplemented } from '../../services/mock-utils'

export type TeamApi = Pick<Api, 'findTeam' | 'getMyTeam' | 'leaveTeam' | 'reportUser' | 'onTeam'>

export const teamMock: TeamApi = {
  findTeam: notImplemented('findTeam'),
  getMyTeam: async () => null,
  leaveTeam: notImplemented('leaveTeam'),
  reportUser: notImplemented('reportUser'),
  onTeam: () => () => {},
}
