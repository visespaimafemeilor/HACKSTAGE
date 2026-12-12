// Implementarea mock a contractului `Api`: doar adună mock-urile din fiecare feature.
// Nu scrieți logică aici: fiecare își editează fișierul din src/features/<feature>/.

import { battleMock } from '../features/battle/api.mock.battle'
import { mapMock } from '../features/map/api.mock.map'
import { teamMock } from '../features/team/api.mock.team'
import { userMock } from '../features/user/api.mock.user'
import { chatMock } from '../features/team/api.mock.chat'
import { friendsMock } from '../features/team/api.mock.friends'
import { dmMock } from '../features/team/api.mock.dm'
import { tonightMock } from '../features/tonight/api.mock.tonight'
import type { Api } from './api'

export const mockApi: Api = {
  ...userMock,
  ...mapMock,
  ...teamMock,
  ...chatMock,
  ...friendsMock,
  ...dmMock,
  ...battleMock,
  ...tonightMock,
}
