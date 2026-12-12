// Mesajele private între prieteni în modul demo, cu aceleași reguli ca pe server
// (20261212235200_direct_messages.sql): doar prietenii, reguli pe vârste, filtru, ritm, 7 zile.
// Prietenul-bot răspunde uneori cu un mesaj rapid, ca să se vadă conversația live și mesajele necitite.
import { emitMockChange } from '../../lib/realtime'
import { uuid } from '../../lib/uuid'
import type { Api } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import { ApiError, type Profile, type TeamMessage } from '../../types'
import { mapWorldPerson } from '../map/api.mock.map'
import { currentProfile } from '../user/api.mock.user'
import { myFriendIds, teamMock } from './api.mock.team'
import {
  CHAT_PRESETS,
  CHAT_RATE,
  CHAT_RATE_WINDOW_MS,
  chatTextError,
  cleanChatText,
  isChatPreset,
  tidyMessage,
  type ChatPreset,
} from './chat'
import { BOTS } from './data/bots'

export type DmMockApi = Pick<Api, 'getDirectMessages' | 'sendDirectMessage' | 'getFriends'>

const DM_KEY = 'qu.dm'
export const DM_KEEP_MS = 7 * 24 * 60 * 60 * 1000
const BOT_REPLY_MS = 2500
const BOT_REPLIES: ChatPreset[] = ['yes', 'meet_stage', 'five_min', 'fire', 'lol', 'heart']

interface StoredDm {
  id: string
  from: string
  to: string
  body: string
  preset: string | null
  created_at: string
  read: boolean
}

function requireMe(): Profile {
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return me
}

const nameOf = (id: string, me: Profile) =>
  id === me.id ? me.display_name : (mapWorldPerson(id) ?? BOTS.find((b) => b.id === id))?.display_name ?? 'Prieten'

function loadAll(): StoredDm[] {
  const since = Date.now() - DM_KEEP_MS
  return load<StoredDm[]>(DM_KEY, []).filter((m) => Date.parse(m.created_at) > since)
}

const between = (a: string, b: string) => (m: StoredDm) => (m.from === a && m.to === b) || (m.from === b && m.to === a)

function requireFriend(me: Profile, friendId: string) {
  if (!friendId || friendId === me.id) throw new ApiError('BAD_INPUT', 'Alege un prieten.')
  if (!myFriendIds(me.id).includes(friendId)) throw new ApiError('FORBIDDEN', 'Poți scrie doar prietenilor tăi de pe QueueUp.')
}

function store(m: StoredDm) {
  save(DM_KEY, [...loadAll(), m])
  emitMockChange('direct_messages', 'INSERT', { id: m.id, from_user: m.from, to_user: m.to })
}

const view = (m: StoredDm, me: Profile): TeamMessage => ({
  id: m.id, user_id: m.from, display_name: nameOf(m.from, me), body: m.body, preset: m.preset,
  created_at: m.created_at, is_me: m.from === me.id,
})

export const dmMock: DmMockApi = {
  // lista de prieteni din api.mock.team, plus câte mesaje necitite ai de la fiecare
  async getFriends() {
    const me = requireMe()
    const list = await teamMock.getFriends()
    const all = loadAll()
    return list.map((f) => ({ ...f, unread: all.filter((m) => m.from === f.user_id && m.to === me.id && !m.read).length }))
  },

  async getDirectMessages(friendId) {
    await delay(80)
    const me = requireMe()
    requireFriend(me, friendId)
    const all = loadAll().map((m) => (m.from === friendId && m.to === me.id ? { ...m, read: true } : m))
    save(DM_KEY, all)
    return all.filter(between(me.id, friendId)).slice(-100).map((m) => view(m, me))
  },

  async sendDirectMessage(friendId, input) {
    await delay(120)
    const me = requireMe()
    requireFriend(me, friendId)
    let body: string
    if (input.preset !== undefined) {
      if (!isChatPreset(input.preset)) throw new ApiError('BAD_INPUT', 'Mesaj rapid necunoscut.')
      body = CHAT_PRESETS[input.preset]
    } else {
      const error = chatTextError(input.body ?? '', me.age_group)
      if (error) throw new ApiError(me.age_group === '14_15' ? 'FORBIDDEN' : 'BAD_INPUT', error)
      body = cleanChatText(tidyMessage(input.body ?? ''))
    }
    const since = Date.now() - CHAT_RATE_WINDOW_MS
    if (loadAll().filter((m) => m.from === me.id && Date.parse(m.created_at) > since).length >= CHAT_RATE) {
      throw new ApiError('BAD_INPUT', 'Prea multe mesaje. Mai așteaptă puțin.')
    }
    const m: StoredDm = {
      id: uuid(), from: me.id, to: friendId, body, preset: input.preset ?? null,
      created_at: new Date().toISOString(), read: false,
    }
    store(m)
    if (Math.random() < 0.7) {
      setTimeout(() => {
        if (!myFriendIds(me.id).includes(friendId)) return
        const preset = BOT_REPLIES[Math.floor(Math.random() * BOT_REPLIES.length)]
        store({
          id: uuid(), from: friendId, to: me.id, body: CHAT_PRESETS[preset], preset,
          created_at: new Date().toISOString(), read: false,
        })
      }, BOT_REPLY_MS)
    }
    return view(m, me)
  },
}
