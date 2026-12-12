// Chatul echipei: live (Realtime pe team_messages, cu polling dacă websocket-ul nu merge).
// 16+ scriu text liber; 14–15 doar mesaje rapide. Mesajele colegilor raportați nu se mai văd.

import { useEffect, useMemo } from 'react'
import { Section } from '../../components/ui'
import type { LiveTopic } from '../../lib/realtime'
import { useLive } from '../../lib/useLive'
import { api } from '../../services/api'
import type { Profile, Team, TeamMember, TeamMessage, TeamMessageInput } from '../../types'
import { ChatBox, MessageAction } from './ChatBox'
import { canWriteFreeText } from './chat'
import { useOptionalInbox } from '../messages/inbox'

export function TeamChat({
  team,
  me,
  hidden,
  onReport,
  onOpenProfile,
}: {
  team: Team
  me: Profile
  hidden: string[]
  onReport: (member: TeamMember) => void
  onOpenProfile: (member: TeamMember) => void
}) {
  const topics = useMemo<LiveTopic[]>(() => [{ table: 'team_messages', event: 'INSERT', filter: `team_id=eq.${team.id}` }], [team.id])
  const { data, setData, refresh } = useLive<TeamMessage[]>(`chat:${team.id}`, topics, () => api.getTeamMessages(), [])
  const messages = data.filter((m) => !hidden.includes(m.user_id))

  // plasă de siguranță: un mesaj trimis cât canalul realtime încă pornește nu se pierde
  useEffect(() => {
    const t = setInterval(refresh, 10_000)
    return () => clearInterval(t)
  }, [refresh])

  // ce vezi aici nu mai apare ca necitit în Mesaje
  const markTeamSeen = useOptionalInbox()?.markTeamSeen
  const last = data.at(-1)?.created_at
  useEffect(() => {
    if (markTeamSeen && last) markTeamSeen(team.id, last)
  }, [markTeamSeen, team.id, last])

  async function send(input: TeamMessageInput) {
    const sent = await api.sendTeamMessage(input)
    setData((list) => (list.some((m) => m.id === sent.id) ? list : [...list, sent]))
    refresh()
  }

  return (
    <Section
      title="Chatul echipei"
      description={
        canWriteFreeText(me.age_group)
          ? 'Îl văd doar colegii tăi și dispare după 24 de ore.'
          : 'Îl văd doar colegii tăi și dispare după 24 de ore. La 14–15 ani trimiți mesaje rapide.'
      }
    >
      <ChatBox
        messages={messages}
        ageGroup={me.age_group}
        onSend={send}
        listLabel="Mesajele echipei"
        inputLabel="Mesaj pentru echipă"
        placeholder="Scrie echipei…"
        emptyText="Niciun mesaj încă. Spune-le unde ești!"
        messageActions={(m, close) => {
          const who = { user_id: m.user_id, display_name: m.display_name }
          return (
            <>
              {team.members.some((t) => t.user_id === m.user_id) && (
                <MessageAction
                  onClick={() => {
                    close()
                    onOpenProfile(who)
                  }}
                >
                  Vezi profilul
                </MessageAction>
              )}
              <MessageAction
                danger
                onClick={() => {
                  close()
                  onReport(who)
                }}
              >
                Raportează pe {m.display_name}
              </MessageAction>
            </>
          )
        }}
      />
    </Section>
  )
}
