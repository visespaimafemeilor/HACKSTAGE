// Profilul colegilor și cererile de prietenie pe Supabase: RPC-urile din 20261212235100_teammate_profiles.sql.
// Pozele vin ca avatar_path și devin URL-uri semnate (Storage semnează doar pozele din grupa ta).
import { supabase } from '../../lib/supabase'
import type { Api } from '../../services/api'
import { toApiError } from '../../services/supabase-errors'
import type { FriendRequest, FriendStatus, TeammateProfile } from '../../types'
import { avatarUrls } from '../user/api.supabase.user'

export type FriendsApi = Pick<Api, 'getTeammateProfile' | 'sendFriendRequest' | 'getFriendRequests' | 'respondFriendRequest'>

type WithPath<T> = Omit<T, 'avatar_url'> & { avatar_path: string | null }

async function withAvatars<T extends { avatar_path: string | null }>(rows: T[]) {
  const urls = await avatarUrls(rows.map((r) => r.avatar_path))
  return rows.map(({ avatar_path, ...r }) => ({ ...r, avatar_url: (avatar_path && urls.get(avatar_path)) || null }))
}

export const friendsSupabase: FriendsApi = {
  async getTeammateProfile(userId) {
    const { data, error } = await supabase().rpc('get_teammate_profile', { p_user: userId })
    if (error) throw toApiError(error)
    const [profile] = await withAvatars([data as WithPath<TeammateProfile>])
    return profile as TeammateProfile
  },

  async sendFriendRequest(userId) {
    const { data, error } = await supabase().rpc('send_friend_request', { p_user: userId })
    if (error) throw toApiError(error)
    return data as FriendStatus
  },

  async getFriendRequests() {
    const { data, error } = await supabase().rpc('get_friend_requests')
    if (error) throw toApiError(error)
    return (await withAvatars((data as WithPath<FriendRequest>[] | null) ?? [])) as FriendRequest[]
  },

  async respondFriendRequest(userId, accept) {
    const { data, error } = await supabase().rpc('respond_friend_request', { p_user: userId, p_accept: accept })
    if (error) throw toApiError(error)
    return data as FriendStatus
  },
}
