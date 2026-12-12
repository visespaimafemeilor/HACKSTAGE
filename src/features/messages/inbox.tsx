// Starea „Mesaje” pentru toată aplicația: grupul echipei (ultimul mesaj + câte n-ai văzut) și prietenii
// (cu necititele din get_friends). Un singur abonament live, în AppShell, folosit de bara de jos (numărul
// de pe tab) și de ecranul Mesaje.
//
// Necititele din chatul echipei se țin pe telefon (qu.teamchat.seen): serverul nu știe ce ai văzut într-un
// chat de grup. Necititele private vin de pe server (read_at).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import type { LiveTopic } from '../../lib/realtime'
import { useLive } from '../../lib/useLive'
import { api } from '../../services/api'
import { load, save } from '../../services/mock-utils'
import type { Friend, Team, TeamMessage } from '../../types'
import { useSession } from '../user/session'
import { countTeamUnread, loadHidden } from './unread'

const SEEN_KEY = 'qu.teamchat.seen'
const seenKey = (meId: string, teamId: string) => `${SEEN_KEY}:${meId}:${teamId}`

interface InboxData {
  team: Team | null
  teamMessages: TeamMessage[]
  friends: Friend[]
}

export interface Inbox {
  ready: boolean
  team: Team | null
  /** ultimul mesaj din chatul echipei (fără colegii raportați) */
  teamLast: TeamMessage | null
  teamUnread: number
  friends: Friend[]
  /** totalul de pe tab-ul Mesaje */
  total: number
  refresh: () => void
  /** ai văzut chatul echipei până la mesajul ăsta */
  markTeamSeen: (teamId: string, upTo: string) => void
}

const EMPTY: InboxData = { team: null, teamMessages: [], friends: [] }
const InboxContext = createContext<Inbox | null>(null)

export function InboxProvider({ children }: { children: ReactNode }) {
  const { profile: me } = useSession()
  const { pathname } = useLocation()
  const [seenTick, setSeenTick] = useState(0)

  const fetcher = useCallback(async (): Promise<InboxData> => {
    const [team, friends] = await Promise.all([api.getMyTeam().catch(() => null), api.getFriends().catch(() => [])])
    const teamMessages = team ? await api.getTeamMessages().catch(() => []) : []
    return { team, teamMessages, friends }
  }, [])

  // ca să știm de ce echipă să ascultăm, ne uităm la ultima citire
  const [teamId, setTeamId] = useState<string | null>(null)
  const topics = useMemo<LiveTopic[]>(() => {
    if (!me) return []
    const t: LiveTopic[] = [
      { table: 'direct_messages', event: 'INSERT', filter: `to_user=eq.${me.id}` },
      { table: 'team_members', event: 'INSERT', filter: `user_id=eq.${me.id}` },
    ]
    if (teamId) t.push({ table: 'team_messages', event: 'INSERT', filter: `team_id=eq.${teamId}` })
    return t
  }, [me, teamId])
  const { data, loading, refresh } = useLive<InboxData>(me ? `inbox:${me.id}` : null, topics, fetcher, EMPTY)

  useEffect(() => setTeamId(data.team?.id ?? null), [data.team?.id])

  // plasă de siguranță (websocket căzut) + la schimbarea ecranului (ai citit o conversație, ai intrat în echipă)
  useEffect(() => {
    if (!me) return
    const t = setInterval(refresh, 15_000)
    return () => clearInterval(t)
  }, [me, refresh])
  useEffect(() => {
    refresh()
  }, [pathname, refresh])

  const markTeamSeen = useCallback(
    (id: string, upTo: string) => {
      if (!me) return
      const key = seenKey(me.id, id)
      if (load<string>(key, '') >= upTo) return
      save(key, upTo)
      setSeenTick((n) => n + 1)
    },
    [me],
  )

  const value = useMemo<Inbox>(() => {
    void seenTick
    const hidden = me ? loadHidden(me.id) : []
    const visible = data.teamMessages.filter((m) => !hidden.includes(m.user_id))
    const seen = me && data.team ? load<string>(seenKey(me.id, data.team.id), '') : ''
    const teamUnread = countTeamUnread(visible, seen, [])
    const dmUnread = data.friends.reduce((n, f) => n + (f.unread ?? 0), 0)
    return {
      ready: !loading,
      team: data.team,
      teamLast: visible.at(-1) ?? null,
      teamUnread,
      friends: data.friends,
      total: teamUnread + dmUnread,
      refresh,
      markTeamSeen,
    }
  }, [data, loading, me, refresh, markTeamSeen, seenTick])

  return <InboxContext.Provider value={value}>{children}</InboxContext.Provider>
}

export function useInbox(): Inbox {
  const v = useContext(InboxContext)
  if (!v) throw new Error('useInbox: lipsește InboxProvider')
  return v
}

/** Varianta care nu cere provider (ex. TeamChat folosit și în afara AppShell, în teste). */
export function useOptionalInbox(): Inbox | null {
  return useContext(InboxContext)
}
