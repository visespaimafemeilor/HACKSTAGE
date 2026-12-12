// Chatul echipei: live (Realtime pe team_messages, cu polling dacă websocket-ul nu merge).
// 16+ scriu text liber; 14–15 doar mesaje rapide. Mesajele colegilor raportați nu se mai văd.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, ErrorText, inputClass, Section } from '../../components/ui'
import type { LiveTopic } from '../../lib/realtime'
import { useLive } from '../../lib/useLive'
import { api } from '../../services/api'
import { ApiError, type Profile, type Team, type TeamMember, type TeamMessage } from '../../types'
import { CHAT_MAX, CHAT_PRESETS, canWriteFreeText, chatTextError, type ChatPreset } from './chat'

const time = (iso: string) => new Date(iso).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })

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
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const freeText = canWriteFreeText(me.age_group)
  const messages = data.filter((m) => !hidden.includes(m.user_id))

  // plasă de siguranță: un mesaj trimis cât canalul realtime încă pornește nu se pierde
  useEffect(() => {
    const t = setInterval(refresh, 10_000)
    return () => clearInterval(t)
  }, [refresh])

  // la mesaj nou, lista coboară până la ultimul
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  async function send(input: { body: string } | { preset: ChatPreset }) {
    setSending(true)
    setError(null)
    try {
      const sent = await api.sendTeamMessage(input)
      setData((list) => (list.some((m) => m.id === sent.id) ? list : [...list, sent]))
      if ('body' in input) setText('')
      refresh()
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Ceva n-a mers. Încearcă din nou.')
    } finally {
      setSending(false)
    }
  }

  const textError = text.trim() ? chatTextError(text, me.age_group) : null

  return (
    <Section
      title="Chatul echipei"
      description={
        freeText
          ? 'Îl văd doar colegii tăi și dispare după 24 de ore.'
          : 'Îl văd doar colegii tăi și dispare după 24 de ore. La 14–15 ani trimiți mesaje rapide.'
      }
    >
      <div className="flex flex-col gap-3">
        <ol
          ref={listRef}
          aria-label="Mesajele echipei"
          aria-live="polite"
          className="flex max-h-80 min-h-24 flex-col gap-2 overflow-y-auto rounded-2xl bg-surface-2 p-3"
        >
          {messages.length === 0 && (
            <li className="m-auto text-center text-sm text-muted">Niciun mesaj încă. Spune-le unde ești!</li>
          )}
          {messages.map((m) => (
            <li key={m.id} className={`flex max-w-[85%] flex-col ${m.is_me ? 'items-end self-end' : 'items-start self-start'}`}>
              {!m.is_me && <span className="px-1 text-xs text-muted">{m.display_name}</span>}
              <button
                type="button"
                disabled={m.is_me}
                onClick={() => setPicked(picked === m.id ? null : m.id)}
                className={`rounded-2xl px-3.5 py-2 text-left text-[15px] leading-snug break-words ${
                  m.is_me ? 'bg-accent text-on-accent' : 'bg-surface'
                }`}
              >
                {m.body}
              </button>
              <span className="px-1 text-[11px] text-muted">{time(m.created_at)}</span>
              {picked === m.id && !m.is_me && (
                <span className="flex gap-3 px-1">
                  {team.members.some((t) => t.user_id === m.user_id) && (
                    <button
                      type="button"
                      className="text-xs font-medium underline underline-offset-2"
                      onClick={() => {
                        setPicked(null)
                        onOpenProfile({ user_id: m.user_id, display_name: m.display_name })
                      }}
                    >
                      Vezi profilul
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-xs font-medium text-danger underline underline-offset-2"
                    onClick={() => {
                      setPicked(null)
                      onReport({ user_id: m.user_id, display_name: m.display_name })
                    }}
                  >
                    Raportează pe {m.display_name}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap gap-2" aria-label="Mesaje rapide">
          {(Object.keys(CHAT_PRESETS) as ChatPreset[]).map((key) => (
            <button
              key={key}
              type="button"
              disabled={sending}
              onClick={() => send({ preset: key })}
              className="rounded-full border border-line px-3 py-1.5 text-sm transition-colors hover:bg-surface-2 disabled:opacity-40"
            >
              {CHAT_PRESETS[key]}
            </button>
          ))}
        </div>

        {freeText && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!textError && text.trim()) send({ body: text })
            }}
          >
            <label htmlFor="chat-text" className="sr-only">Mesaj pentru echipă</label>
            <input
              id="chat-text"
              value={text}
              maxLength={CHAT_MAX}
              onChange={(e) => setText(e.target.value)}
              placeholder="Scrie echipei…"
              autoComplete="off"
              className={`${inputClass} flex-1`}
            />
            <Button type="submit" loading={sending} disabled={!text.trim() || !!textError}>
              Trimite
            </Button>
          </form>
        )}
        <ErrorText>{error ?? textError}</ErrorText>
      </div>
    </Section>
  )
}
