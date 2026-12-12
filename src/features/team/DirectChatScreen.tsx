// Mesaje private cu un prieten (/messages/:userId; vechiul /friends/:userId merge și el). Live prin Realtime pe direct_messages (mesajele către
// mine), cu re-citire la 10 s ca plasă de siguranță. Doar între prieteni: după ce vă ștergeți din
// prieteni, serverul nu mai arată conversația.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '../../components/ui'
import { Icon } from '../../components/icons'
import type { LiveTopic } from '../../lib/realtime'
import { useLive } from '../../lib/useLive'
import { api } from '../../services/api'
import type { Friend, TeamMember, TeamMessage, TeamMessageInput } from '../../types'
import { Avatar } from '../user/Avatar'
import { useSession } from '../user/session'
import { ChatBox, MessageAction } from './ChatBox'
import { canWriteFreeText } from './chat'
import { ReportSheet } from './ReportSheet'
import { TeammateSheet } from './TeammateSheet'

export function DirectChatScreen() {
  const { userId = '' } = useParams()
  const { profile: me } = useSession()
  const navigate = useNavigate()
  const [friend, setFriend] = useState<Friend | null | undefined>(undefined)
  const [viewing, setViewing] = useState(false)
  const [reporting, setReporting] = useState<TeamMember | null>(null)

  useEffect(() => {
    api
      .getFriends()
      .then((list) => setFriend(list.find((f) => f.user_id === userId) ?? null))
      .catch(() => setFriend(null))
  }, [userId])

  const topics = useMemo<LiveTopic[]>(
    () => (me ? [{ table: 'direct_messages', event: 'INSERT', filter: `to_user=eq.${me.id}` }] : []),
    [me],
  )
  const fetcher = useCallback(() => api.getDirectMessages(userId), [userId])
  const { data, setData, refresh } = useLive<TeamMessage[]>(friend ? `dm:${userId}` : null, topics, fetcher, [])

  useEffect(() => {
    if (!friend) return
    const t = setInterval(refresh, 10_000)
    return () => clearInterval(t)
  }, [friend, refresh])

  if (!me) return null

  async function send(input: TeamMessageInput) {
    const sent = await api.sendDirectMessage(userId, input)
    setData((list) => (list.some((m) => m.id === sent.id) ? list : [...list, sent]))
    refresh()
  }

  async function report(member: TeamMember, reason: string) {
    await api.reportUser(member.user_id, `Mesaj privat: ${reason}`)
    await api.removeFriend(member.user_id)
    setReporting(null)
    navigate('/messages', { replace: true })
  }

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/messages'))
  const name = friend?.display_name ?? ''
  const who = { user_id: userId, display_name: name }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={back}
          aria-label="Înapoi"
          className="grid min-h-11 min-w-11 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Icon name="back" className="h-5 w-5" />
        </button>
        {friend && (
          <button type="button" onClick={() => setViewing(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <Avatar name={name} size={40} />
            <span className="min-w-0">
              <span className="block truncate text-lg font-semibold">{name}</span>
              <span className="block text-xs text-muted">Vezi profilul</span>
            </span>
          </button>
        )}
      </header>

      {friend === undefined && <p className="text-sm text-muted">Se încarcă…</p>}
      {friend === null && (
        <div className="flex flex-col items-start gap-3 rounded-[22px] bg-surface p-5">
          <p className="font-semibold">Nu mai sunteți prieteni pe QueueUp.</p>
          <p className="text-sm text-muted">Mesajele private merg doar între prieteni.</p>
          <Button variant="secondary" onClick={() => navigate('/me')}>
            Înapoi la profil
          </Button>
        </div>
      )}

      {friend && (
        <>
          <p className="-mt-2 text-sm text-muted">
            Vă vedeți mesajele doar voi doi; dispar după 7 zile.
            {!canWriteFreeText(me.age_group) && ' La 14–15 ani trimiți mesaje rapide.'}
          </p>
          <ChatBox
            messages={data}
            ageGroup={me.age_group}
            onSend={send}
            showNames={false}
            listClassName="min-h-[40dvh] max-h-[55dvh]"
            listLabel={`Mesajele cu ${name}`}
            inputLabel={`Mesaj pentru ${name}`}
            placeholder={`Scrie-i lui ${name}…`}
            emptyText="Niciun mesaj încă. Salută!"
            messageActions={(_m, close) => (
              <MessageAction
                danger
                onClick={() => {
                  close()
                  setReporting(who)
                }}
              >
                Raportează pe {name}
              </MessageAction>
            )}
          />
          <button
            type="button"
            className="self-start text-sm text-muted underline underline-offset-2 hover:text-fg"
            onClick={() => setReporting(who)}
          >
            Raportează pe {name}
          </button>
        </>
      )}

      {viewing && friend && (
        <TeammateSheet
          member={who}
          inChat
          onClose={() => setViewing(false)}
          onReport={(m) => {
            setViewing(false)
            setReporting(m)
          }}
        />
      )}
      {reporting && (
        <ReportSheet
          member={reporting}
          note="Îl scoatem și din prietenii tăi, deci nu-ți mai poate scrie."
          onClose={() => setReporting(null)}
          onSubmit={report}
        />
      )}
    </div>
  )
}
