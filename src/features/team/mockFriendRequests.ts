// Cererile de prietenie din modul demo (localStorage), folosite și de api.mock.friends.ts (colegi de echipă)
// și de api.mock.team.ts (adăugare după cod). Pe server: tabelul friend_requests.
import { load, save } from '../../services/mock-utils'

const REQ_KEY = 'qu.friendreq'

export interface MockFriendRequest {
  from: string
  to: string
  declined: boolean
  created_at: string
}

export const loadFriendReqs = () => load<MockFriendRequest[]>(REQ_KEY, [])
export const saveFriendReqs = (r: MockFriendRequest[]) => save(REQ_KEY, r)

/** Scoate cererile dintre doi oameni (în ambele sensuri), de ex. după ce devin prieteni. */
export const dropFriendReqs = (a: string, b: string) =>
  saveFriendReqs(loadFriendReqs().filter((r) => !((r.from === a && r.to === b) || (r.from === b && r.to === a))))
