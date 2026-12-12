// Lista de mesaje + mesajele rapide + câmpul de text, comune chatului de echipă și mesajelor private.
// 16+ scriu text liber; 14–15 doar mesaje rapide (regulile sunt verificate și pe server).

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, ErrorText, inputClass } from '../../components/ui'
import { ApiError, type AgeGroup, type TeamMessage, type TeamMessageInput } from '../../types'
import { CHAT_MAX, CHAT_PRESETS, canWriteFreeText, chatTextError, type ChatPreset } from './chat'

const time = (iso: string) => new Date(iso).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })

export function ChatBox({
  messages,
  ageGroup,
  onSend,
  listLabel,
  inputLabel,
  placeholder,
  emptyText,
  showNames = true,
  listClassName = 'max-h-80 min-h-24',
  messageActions,
}: {
  messages: TeamMessage[]
  ageGroup: AgeGroup
  onSend: (input: TeamMessageInput) => Promise<void>
  listLabel: string
  inputLabel: string
  placeholder: string
  emptyText: string
  /** numele autorului deasupra mesajelor celorlalți (în chatul de echipă; în privat nu e nevoie) */
  showNames?: boolean
  listClassName?: string
  /** acțiunile care apar sub un mesaj al altcuiva când apeși pe el (profil, raportare) */
  messageActions?: (m: TeamMessage, close: () => void) => ReactNode
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const freeText = canWriteFreeText(ageGroup)

  // la mesaj nou, lista coboară până la ultimul
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  async function send(input: TeamMessageInput) {
    setSending(true)
    setError(null)
    try {
      await onSend(input)
      if (input.body !== undefined) setText('')
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Ceva n-a mers. Încearcă din nou.')
    } finally {
      setSending(false)
    }
  }

  const textError = text.trim() ? chatTextError(text, ageGroup) : null

  return (
    <div className="flex flex-col gap-3">
      <ol
        ref={listRef}
        aria-label={listLabel}
        aria-live="polite"
        className={`flex flex-col gap-2 overflow-y-auto rounded-2xl bg-surface-2 p-3 ${listClassName}`}
      >
        {messages.length === 0 && <li className="m-auto text-center text-sm text-muted">{emptyText}</li>}
        {messages.map((m) => (
          <li key={m.id} className={`flex max-w-[85%] flex-col ${m.is_me ? 'items-end self-end' : 'items-start self-start'}`}>
            {!m.is_me && showNames && <span className="px-1 text-xs text-muted">{m.display_name}</span>}
            <button
              type="button"
              disabled={m.is_me || !messageActions}
              onClick={() => setPicked(picked === m.id ? null : m.id)}
              className={`rounded-2xl px-3.5 py-2 text-left text-[15px] leading-snug break-words ${
                m.is_me ? 'bg-accent text-on-accent' : 'bg-surface'
              }`}
            >
              {m.body}
            </button>
            <span className="px-1 text-[11px] text-muted">{time(m.created_at)}</span>
            {picked === m.id && !m.is_me && messageActions && (
              <span className="flex gap-3 px-1">{messageActions(m, () => setPicked(null))}</span>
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
          <label htmlFor="chat-text" className="sr-only">
            {inputLabel}
          </label>
          <input
            id="chat-text"
            value={text}
            maxLength={CHAT_MAX}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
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
  )
}

/** Butoanele sub un mesaj: link simplu, roșu pentru raportare. */
export function MessageAction({ children, danger, onClick }: { children: ReactNode; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`text-xs font-medium underline underline-offset-2 ${danger ? 'text-danger' : ''}`}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
