// Profilul colegilor și cererile de prietenie în modul demo, cu aceleași reguli ca pe server
// (20261212235100_teammate_profiles.sql, 20261212235200_direct_messages.sql): profil pentru colegi și prieteni, prietenie doar la acceptare,
// cereri reciproce = prieteni, refuzul nu se anunță. Colegii-boți acceptă după câteva secunde, iar unul
// îți trimite el o cerere la scurt timp după ce intri în echipă, ca să se vadă ambele fluxuri.

import { delay } from '../../services/mock-utils'
import { ApiError, type FriendRequest, type FriendStatus, type Profile, type TeammateProfile } from '../../types'
import { mapWorldPerson } from '../map/api.mock.map'
import { currentProfile } from '../user/api.mock.user'
import { teamMock, myFriendIds, saveFriendIds } from './api.mock.team'
import { BOTS } from './data/bots'
import type { FriendsApi } from './api.supabase.friends'
import { dropFriendReqs, loadFriendReqs, saveFriendReqs, type MockFriendRequest } from './mockFriendRequests'

const BOT_ACCEPT_MS = 2500
const BOT_REQUEST_MS = 8000

type Req = MockFriendRequest

function requireMe(): Profile {
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return me
}

const loadReqs = loadFriendReqs
const saveReqs = (r: Req[]) => saveFriendReqs(r)

function person(id: string): (Profile & { avatar_url?: string | null }) | null {
  return mapWorldPerson(id) ?? BOTS.find((b) => b.id === id) ?? null
}

function statusOf(meId: string, otherId: string): FriendStatus {
  if (myFriendIds(meId).includes(otherId)) return 'friends'
  const reqs = loadReqs()
  if (reqs.some((r) => r.from === meId && r.to === otherId)) return 'sent'
  if (reqs.some((r) => r.from === otherId && r.to === meId && !r.declined)) return 'received'
  return 'none'
}

function befriend(meId: string, otherId: string) {
  if (!myFriendIds(meId).includes(otherId)) saveFriendIds(meId, [...myFriendIds(meId), otherId])
  dropFriendReqs(meId, otherId)
}

async function requireTeammate(me: Profile, userId: string) {
  if (!userId || userId === me.id) throw new ApiError('BAD_INPUT', 'Alege un coleg de echipă.')
  const team = await teamMock.getMyTeam()
  const member = team?.members.find((m) => m.user_id === userId)
  if (!team || !member) throw new ApiError('FORBIDDEN', 'Poți vedea doar profilul colegilor din echipa ta.')
  return { team, member }
}

// o singură cerere-demo de la un coleg, per echipă
const seededTeams = new Set<string>()
async function maybeSeedRequest(me: Profile) {
  const team = await teamMock.getMyTeam()
  if (!team || seededTeams.has(team.id)) return
  seededTeams.add(team.id)
  setTimeout(() => {
    const current = currentProfile()
    if (current?.id !== me.id) return
    const bot = team.members.find((m) => m.user_id !== me.id && person(m.user_id) && statusOf(me.id, m.user_id) === 'none')
    if (!bot) return
    saveReqs([...loadReqs(), { from: bot.user_id, to: me.id, declined: false, created_at: new Date().toISOString() }])
  }, BOT_REQUEST_MS)
}

// o cerere-demo „după cod” de la cineva din grupa ta, din afara echipei: o dată pe sesiune
let seededStranger = false
function maybeSeedStrangerRequest(me: Profile) {
  if (seededStranger) return
  seededStranger = true
  setTimeout(async () => {
    const current = currentProfile()
    if (current?.id !== me.id) return
    const team = await teamMock.getMyTeam().catch(() => null)
    const bot = BOTS.find(
      (b) =>
        b.festival_id === me.festival_id &&
        b.age_group === me.age_group &&
        !b.is_ghost &&
        !team?.members.some((m) => m.user_id === b.id) &&
        statusOf(me.id, b.id) === 'none' &&
        !loadReqs().some((r) => r.from === b.id || r.to === b.id),
    )
    if (!bot) return
    saveReqs([...loadReqs(), { from: bot.id, to: me.id, declined: false, created_at: new Date().toISOString() }])
  }, BOT_REQUEST_MS)
}

export const friendsMock: FriendsApi = {
  async getTeammateProfile(userId) {
    await delay(150)
    const me = requireMe()
    // ca pe server: profilul se vede pentru colegii de echipă și pentru prieteni
    const isFriend = !!userId && userId !== me.id && myFriendIds(me.id).includes(userId)
    const member = isFriend ? null : (await requireTeammate(me, userId)).member
    const p = person(userId)
    const artists = p?.artists ?? []
    const mine = new Set(me.artists.map((a) => a.toLowerCase()))
    return {
      user_id: userId,
      display_name: p?.display_name ?? member?.display_name ?? 'Prieten',
      avatar_url: p?.avatar_url ?? null,
      artists,
      common_artists: artists.filter((a) => mine.has(a.toLowerCase())),
      genres: p?.genres ?? [],
      interests: p?.interests ?? [],
      languages: p?.languages ?? [],
      looking_for: p?.looking_for ?? [],
      festival_vibe: p?.festival_vibe ?? null,
      social_style: p?.social_style ?? null,
      play_style: p?.play_style ?? null,
      friend_status: statusOf(me.id, userId),
    } satisfies TeammateProfile
  },

  async sendFriendRequest(userId) {
    await delay(200)
    const me = requireMe()
    await requireTeammate(me, userId)
    const status = statusOf(me.id, userId)
    if (status === 'friends' || status === 'sent') return status
    if (loadReqs().some((r) => r.from === userId && r.to === me.id)) {
      befriend(me.id, userId)
      return 'friends'
    }
    saveReqs([...loadReqs(), { from: me.id, to: userId, declined: false, created_at: new Date().toISOString() }])
    // colegul-bot acceptă după câteva secunde
    if (person(userId)) {
      setTimeout(() => {
        if (loadReqs().some((r) => r.from === me.id && r.to === userId)) befriend(me.id, userId)
      }, BOT_ACCEPT_MS)
    }
    return 'sent'
  },

  async getFriendRequests() {
    await delay(80)
    const me = requireMe()
    void maybeSeedRequest(me)
    maybeSeedStrangerRequest(me)
    return loadReqs()
      .filter((r) => r.to === me.id && !r.declined)
      .map((r): FriendRequest | null => {
        const p = person(r.from)
        return p ? { user_id: r.from, display_name: p.display_name, avatar_url: p.avatar_url ?? null, created_at: r.created_at } : null
      })
      .filter((r): r is FriendRequest => !!r)
  },

  async respondFriendRequest(userId, accept) {
    await delay(200)
    const me = requireMe()
    const reqs = loadReqs()
    const req = reqs.find((r) => r.from === userId && r.to === me.id && !r.declined)
    if (!req) throw new ApiError('BAD_INPUT', 'Cererea nu mai există.')
    if (!accept) {
      saveReqs(reqs.map((r) => (r === req ? { ...r, declined: true } : r)))
      return 'none'
    }
    befriend(me.id, userId)
    return 'friends'
  },
}

