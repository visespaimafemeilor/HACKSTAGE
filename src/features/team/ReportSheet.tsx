// Fereastra de raportare a unui coleg de echipă sau a unui prieten: motivul ales dintr-o listă.
// Raportul ajunge la organizatori (tabelul reports); cel raportat nu află cine l-a raportat.

import { useEffect, useRef, useState } from 'react'
import { Button, ErrorText } from '../../components/ui'
import { ApiError, type TeamMember } from '../../types'

const REPORT_REASONS = ['Comportament nepotrivit', 'Limbaj jignitor', 'Spam sau reclame', 'Pare să nu aibă vârsta potrivită']

function errorMessage(e: unknown) {
  return e instanceof ApiError || e instanceof Error ? e.message : 'Ceva n-a mers. Încearcă din nou.'
}

export function ReportSheet({
  member,
  note,
  onClose,
  onSubmit,
}: {
  member: TeamMember
  /** ce se mai întâmplă după raportare (ex. ștergerea din prieteni) */
  note?: string
  onClose: () => void
  onSubmit: (m: TeamMember, reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  // Escape închide; focusul intră în dialog și se întoarce unde era la închidere
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])

  async function send() {
    if (!reason) return
    setSending(true)
    setError(null)
    try {
      await onSubmit(member, reason)
    } catch (e) {
      setError(errorMessage(e))
      setSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] flex items-end bg-black/50" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        className="safe-bottom mx-auto w-full max-w-md rounded-t-[26px] bg-surface px-5 pt-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="report-title" className="text-xl font-semibold tracking-tight">
          Raportează pe {member.display_name}
        </h2>
        <p className="mt-1 text-sm text-muted">
          Raportul ajunge la organizatori. {member.display_name} nu află cine l-a raportat.
          {note && ` ${note}`}
        </p>
        <fieldset className="mt-4">
          <legend className="sr-only">Motivul raportării</legend>
          <div className="flex flex-col divide-y divide-line border-y border-line">
            {REPORT_REASONS.map((r) => (
              <label key={r} className="flex min-h-12 cursor-pointer items-center gap-3">
                <input
                  type="radio"
                  name="report-reason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                {r}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
        <div className="mt-4 flex gap-2 pb-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Anulează
          </Button>
          <Button className="flex-1" disabled={!reason} loading={sending} onClick={send}>
            Trimite
          </Button>
        </div>
      </div>
    </div>
  )
}
