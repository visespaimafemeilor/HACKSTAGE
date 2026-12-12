import { useState } from 'react'
import { Button } from '../../components/ui'
import { api } from '../../services/api'
import { TONIGHT_PICKS_MAX, type TonightCrowd } from '../../types'
import { errorText } from '../map/errors'

type Props = {
  crowd: TonightCrowd
  onVoted: (crowd: TonightCrowd) => void
  /** butonul secundar („Sari” în card, „Renunță” când schimbi votul); lipsă = fără buton */
  onCancel?: () => void
  cancelLabel?: string
  /** în card lista de artiști se derulează, ca să rămână mic */
  compact?: boolean
}

/** Alegerea a 1–3 artiști care cântă azi; „Trimite” votează (revotul înlocuiește votul de azi). */
export default function TonightVote({ crowd, onVoted, onCancel, cancelLabel = 'Sari', compact }: Props) {
  // dacă ai votat deja, pornești de la alegerea ta
  const [picks, setPicks] = useState<string[]>(() => crowd.concerts.filter((c) => c.mine).map((c) => c.artist_id))
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = (id: string) => {
    setError(null)
    setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < TONIGHT_PICKS_MAX ? [...p, id] : p))
  }

  const send = async () => {
    setSending(true)
    setError(null)
    try {
      onVoted(await api.voteTonight(picks))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSending(false)
    }
  }

  return (
    <div>
      <p className="text-sm text-muted">Alege până la {TONIGHT_PICKS_MAX}. Îți spunem cât de plin va fi și când să ajungi.</p>
      <div className={`mt-3 flex flex-wrap gap-2 ${compact ? 'max-h-40 overflow-y-auto' : ''}`}>
        {crowd.concerts.map((c) => {
          const on = picks.includes(c.artist_id)
          const full = !on && picks.length >= TONIGHT_PICKS_MAX
          return (
            <button
              key={c.artist_id}
              type="button"
              aria-pressed={on}
              disabled={full}
              onClick={() => toggle(c.artist_id)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-[15px] transition-colors disabled:opacity-40 ${
                on ? 'border-accent bg-accent font-medium text-on-accent' : 'border-line text-fg/80 hover:border-muted hover:text-fg'
              }`}
            >
              {c.artist_name}
              <span className={`text-xs tabular-nums ${on ? 'text-on-accent/80' : 'text-muted'}`}>{c.starts_at}</span>
            </button>
          )
        })}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-3 flex items-center justify-end gap-2">
        {onCancel && <Button variant="ghost" onClick={onCancel} disabled={sending} className="min-h-11 px-4">{cancelLabel}</Button>}
        <Button onClick={send} loading={sending} disabled={picks.length === 0} className="min-h-11 px-5">
          {picks.length ? `Trimite (${picks.length})` : 'Trimite'}
        </Button>
      </div>
    </div>
  )
}
