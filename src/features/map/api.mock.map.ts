// Mock pentru hartă (FE-05/06). Înlocuiește schițele cu date din JSON.

import type { Api } from '../../services/api'
import { notImplemented } from '../../services/mock-utils'

export type MapApi = Pick<Api, 'joinQueue' | 'getQueueDensity' | 'getTeamMarkers'>

export const mapMock: MapApi = {
  joinQueue: notImplemented('joinQueue'),
  getQueueDensity: async () => [],
  getTeamMarkers: async () => [],
}
