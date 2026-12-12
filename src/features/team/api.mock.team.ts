// Mock pentru echipe (FE-07). Profilul curent: currentProfile() din features/user/api.mock.user.

import type { Api } from '../../services/api'
import { notImplemented } from '../../services/mock-utils'
// Matching-ul mock folosește boții și pozițiile de pe hartă (features/map). Înlocuiți când faceți FE-07.
import { findTeamInMapWorld, getMyTeamInMapWorld } from '../map/api.mock.map'

export type TeamApi = Pick<Api, 'findTeam' | 'getMyTeam' | 'leaveTeam' | 'reportUser' | 'onTeam'>

export const teamMock: TeamApi = {
  findTeam: findTeamInMapWorld,
  getMyTeam: getMyTeamInMapWorld,
  leaveTeam: notImplemented('leaveTeam'),
  reportUser: notImplemented('reportUser'),
  onTeam: () => () => {},
}
