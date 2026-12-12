// Chatul de echipă în modul demo: mesajele stau în localStorage, pe echipă, cu aceleași reguli ca pe
// server (src/features/team/chat.ts). Un coleg-bot răspunde uneori, ca să se vadă chatul live.
import { emitMockChange } from '../../lib/realtime'
import { uuid } from '../../lib/uuid'
import type { Api } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import { ApiError, type Profile, type Team, type TeamMessage } from '../../types'
import { currentProfile } from '../user/api.mock.user'
import { teamMock } from './api.mock.team'
import {
  CHAT_KEEP_MS,
  CHAT_PRESETS,
  CHAT_RATE,
  CHAT_RATE_WINDOW_MS,
  chatTextError,
  cleanChatText,
  isChatPreset,
  tidyMessage,
  type ChatPreset,
} from './chat'

export type ChatApi = Pick<Api, 'getTeamMessages' | 'sendTeamMessage'>

const CHAT_KEY = 'qu.chat' // teamId -> mesajele
const BOT_REPLY_MS = 2500
const BOT_REPLIES: ChatPreset[] = ['yes', 'meet_stage', 'five_min', 'fire', 'lol', 'battle']

interface StoredMessage {
  id: string
  team_id: string
  user_id: string
  display_name: string
  body: string
  preset: string | null
  created_at: string
}

function loadChat(teamId: string): StoredMessage[] {
  const since = Date.now() - CHAT_KEEP_MS
  return (load<Record<string, StoredMessage[]>>(CHAT_KEY, {})[teamId] ?? []).filter(
    (m) => Date.parse(m.created_at) > since,
  )
}

function saveMessage(m: StoredMessage) {
  const all = load<Record<string, StoredMessage[]>>(CHAT_KEY, {})
  all[m.team_id] = [...loadChat(m.team_id), m]
  save(CHAT_KEY, all)
  emitMockChange('team_messages', 'INSERT', { id: m.id, team_id: m.team_id, user_id: m.user_id })
}

const view = (m: StoredMessage, me: Profile): TeamMessage => ({
  id: m.id, user_id: m.user_id, display_name: m.display_name, body: m.body, preset: m.preset,
  created_at: m.created_at, is_me: m.user_id === me.id,
})

async function myTeam(): Promise<{ me: Profile; team: Team | null }> {
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return { me, team: await teamMock.getMyTeam() }
}

/** Un coleg (nu tu) răspunde cu un mesaj rapid, după câteva secunde. */
function scheduleBotReply(team: Team, me: Profile) {
  const mates = team.members.filter((m) => m.user_id !== me.id)
  if (!mates.length) return
  setTimeout(() => {
    const mate = mates[Math.floor(Math.random() * mates.length)]
    const preset = BOT_REPLIES[Math.floor(Math.random() * BOT_REPLIES.length)]
    saveMessage({
      id: uuid(), team_id: team.id, user_id: mate.user_id, display_name: mate.display_name,
      body: CHAT_PRESETS[preset], preset, created_at: new Date().toISOString(),
    })
  }, BOT_REPLY_MS)
}

export const chatMock: ChatApi = {
  async getTeamMessages() {
    await delay(80)
    const { me, team } = await myTeam()
    return team ? loadChat(team.id).slice(-100).map((m) => view(m, me)) : []
  },

  async sendTeamMessage(input) {
    await delay(120)
    const { me, team } = await myTeam()
    if (!team) throw new ApiError('FORBIDDEN', 'Intră într-o echipă ca să scrii în chat.')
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
    if (loadChat(team.id).filter((m) => m.user_id === me.id && Date.parse(m.created_at) > since).length >= CHAT_RATE) {
      throw new ApiError('BAD_INPUT', 'Prea multe mesaje. Mai așteaptă puțin.')
    }
    const m: StoredMessage = {
      id: uuid(), team_id: team.id, user_id: me.id, display_name: me.display_name, body,
      preset: input.preset ?? null, created_at: new Date().toISOString(),
    }
    saveMessage(m)
    if (Math.random() < 0.6) scheduleBotReply(team, me)
    return view(m, me)
  },
}
