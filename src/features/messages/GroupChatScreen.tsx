// Chatul echipei ca o conversație de grup, pe tot ecranul (/messages/team). Același chat ca în ecranul
// Echipă: aceleași mesaje, aceleași reguli (16+ text liber, 14–15 mesaje rapide), dispare după 24 de ore.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui'
import { Icon } from '../../components/icons'
import type { LiveTopic } from '../../lib/realtime'
import { useLive } from '../../lib/useLive'
import { api } from '../../services/api'
import { save } from '../../services/mock-utils'
import type { TeamMember, TeamMessage, TeamMessageInput } from '../../types'
import { useSession } from '../user/session'
import { ChatBox, MessageAction } from '../team/ChatBox'
import { canWriteFreeText } from '../team/chat'
import { ReportSheet } from '../team/ReportSheet'
import { TeammateSheet } from '../team/TeammateSheet'
import { useInbox } from './inbox'
import { hiddenKeyFor, loadHidden } from './unread'

export function GroupChatScreen() {
  const { profile: me } = useSession()
  const { team, ready, markTeamSeen } = useInbox()
  const navigate = useNavigate()
  const [hidden, setHidden] = useState<string[]>(() => (me ? loadHidden(me.id) : []))
  const [viewing, setViewing] = useState<TeamMember | null>(null)
  const [reporting, setReporting] = useState<TeamMember | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const topics = useMemo<LiveTopic[]>(
    () => (team ? [{ table: 'team_messages', event: 'INSERT', filter: `team_id=eq.${team.id}` }] : []),
    [team],
  )
  const { data, setData, refresh } = useLive<TeamMessage[]>(team ? `group:${team.id}` : null, topics, () => api.getTeamMessages(), [])
  const messages = data.filter((m) => !hidden.includes(m.user_id))

  useEffect(() => {
    if (!team) return
    const t = setInterval(refresh, 10_000)
    return () => clearInterval(t)
  }, [team, refresh])

  // cât stai în conversație, tot ce apare e „văzut”
  const last = data.at(-1)?.created_at
  useEffect(() => {
    if (team && last) markTeamSeen(team.id, last)
  }, [team, last, markTeamSeen])

  if (!me) return null

  async function send(input: TeamMessageInput) {
    const sent = await api.sendTeamMessage(input)
    setData((list) => (list.some((m) => m.id === sent.id) ? list : [...list, sent]))
    refresh()
  }

  async function report(member: TeamMember, reason: string) {
    await api.reportUser(member.user_id, reason)
    const next = [...new Set([...hidden, member.user_id])]
    save(hiddenKeyFor(me!.id), next)
    setHidden(next)
    setReporting(null)
    setNotice(`Mulțumim. L-am raportat pe ${member.display_name}; nu-i mai vezi mesajele.`)
  }

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/messages'))
  const members = team ? team.members.filter((m) => !hidden.includes(m.user_id)) : []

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
        {team && (
          <button type="button" onClick={() => navigate('/team')} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white" style={{ background: team.color }} aria-hidden>
              <Icon name="team" className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-lg font-semibold">{team.name}</span>
              <span className="block truncate text-xs text-muted">{['tu', ...members.filter((m) => m.user_id !== me.id).map((m) => m.display_name)].join(', ')}</span>
            </span>
          </button>
        )}
      </header>

      {!team && ready && (
        <div className="flex flex-col items-start gap-3 rounded-[22px] bg-surface p-5">
          <p className="font-semibold">Nu ești în nicio echipă.</p>
          <p className="text-sm text-muted">Chatul de grup apare când intri într-o echipă.</p>
          <Button variant="secondary" onClick={() => navigate('/team')}>
            Caută o echipă
          </Button>
        </div>
      )}
      {!team && !ready && <p className="text-sm text-muted">Se încarcă…</p>}

      {team && (
        <>
          <p className="-mt-2 text-sm text-muted">
            Îl văd doar colegii tăi și dispare după 24 de ore.
            {!canWriteFreeText(me.age_group) && ' La 14–15 ani trimiți mesaje rapide.'}
          </p>
          {notice && (
            <p role="status" className="rounded-2xl bg-surface p-3 text-sm">
              {notice}
            </p>
          )}
          <ChatBox
            messages={messages}
            ageGroup={me.age_group}
            onSend={send}
            listClassName="min-h-[40dvh] max-h-[55dvh]"
            listLabel={`Mesajele echipei ${team.name}`}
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
                        setViewing(who)
                      }}
                    >
                      Vezi profilul
                    </MessageAction>
                  )}
                  <MessageAction
                    danger
                    onClick={() => {
                      close()
                      setReporting(who)
                    }}
                  >
                    Raportează pe {m.display_name}
                  </MessageAction>
                </>
              )
            }}
          />
        </>
      )}

      {viewing && (
        <TeammateSheet
          member={viewing}
          onClose={() => setViewing(null)}
          onReport={(m) => {
            setViewing(null)
            setReporting(m)
          }}
        />
      )}
      {reporting && <ReportSheet member={reporting} onClose={() => setReporting(null)} onSubmit={report} />}
    </div>
  )
}
