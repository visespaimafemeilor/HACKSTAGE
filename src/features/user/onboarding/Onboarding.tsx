import { lazy, Suspense, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ThemeToggle } from '../../../components/ThemeProvider'
import { ArtistPicker } from '../ArtistPicker'
import { Button, ErrorText } from '../../../components/ui'
import demoTickets from '../data/demo-tickets.json'

// Online (secret real pe server) biletele demo n-ar trece: le ascundem cu VITE_DEMO_TICKETS=false.
const showDemo = import.meta.env.VITE_DEMO_TICKETS !== 'false'
import festivals from '../data/festivals.json'
import { useSession } from '../session'
import { parseTicket, type ParsedTicket } from '../ticket'
import { api } from '../../../services/api'
import { ApiError, ARTISTS_MIN, DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, type Festival } from '../../../types'

const QrScanner = lazy(() => import('./QrScanner').then((m) => ({ default: m.QrScanner })))

type Step = 'ticket' | 'name' | 'artists'
const STEPS: Step[] = ['ticket', 'name', 'artists']

const ERROR_TEXT: Partial<Record<string, string>> = {
  INVALID_TICKET: 'Biletul nu e valid. Verifică dacă ai scanat codul QU1 corect.',
  TICKET_USED: 'Biletul a fost deja folosit pe alt cont.',
  FORBIDDEN: 'QueueUp e disponibil de la 14 ani.',
}

function festivalName(id: string) {
  return (festivals as Festival[]).find((f) => f.id === id)?.name ?? id
}

export function Onboarding() {
  const navigate = useNavigate()
  const { setProfile } = useSession()
  const [step, setStep] = useState<Step>('ticket')
  const [ticket, setTicket] = useState<ParsedTicket | null>(null)
  const [name, setName] = useState('')
  const [artists, setArtists] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const back = () => {
    setError(null)
    setStep(STEPS[Math.max(0, STEPS.indexOf(step) - 1)])
  }

  async function finish() {
    if (!ticket) return
    setSubmitting(true)
    setError(null)
    try {
      const profile = await api.claimTicket({ ticket: ticket.raw, displayName: name.trim(), artists })
      setProfile(profile)
      navigate('/me', { replace: true })
    } catch (e) {
      const code = e instanceof ApiError ? e.code : ''
      setError(ERROR_TEXT[code] ?? (e instanceof Error ? e.message : 'Ceva n-a mers. Încearcă din nou.'))
      if (code === 'INVALID_TICKET' || code === 'TICKET_USED') setStep('ticket')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="app-height safe-top safe-bottom mx-auto flex max-w-md flex-col px-5">
      <header className="mb-6 flex items-center gap-3">
        {step !== 'ticket' ? (
          <button type="button" onClick={back} aria-label="Înapoi" className="-ml-2 min-h-11 min-w-11 text-2xl">
            ‹
          </button>
        ) : (
          <span className="text-xl font-black tracking-tight">
            Queue<span className="text-accent">Up</span>
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <div className="flex gap-1.5" aria-label={`Pasul ${STEPS.indexOf(step) + 1} din 3`}>
            {STEPS.map((s, i) => (
              <span
                key={s}
                className={`h-1.5 w-8 rounded-full ${i <= STEPS.indexOf(step) ? 'bg-accent' : 'bg-line'}`}
              />
            ))}
          </div>
          <ThemeToggle />
        </div>
      </header>

      {step === 'ticket' && (
        <TicketStep
          error={error}
          onTicket={(t) => {
            setError(null)
            setTicket(t)
            setStep('name')
          }}
        />
      )}

      {step === 'name' && ticket && (
        <form
          className="flex flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            setStep('artists')
          }}
        >
          <h1 className="text-3xl font-bold">Cum să-ți spunem?</h1>
          <p className="mt-2 text-muted">
            Bilet pentru <span className="text-fg">{festivalName(ticket.payload.f)}</span>. Numele îl vede echipa
            ta și, dacă joci singur, ceilalți din grupa ta de vârstă.
          </p>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={DISPLAY_NAME_MAX}
            placeholder="Nume sau poreclă"
            autoComplete="nickname"
            className="mt-8 min-h-12 w-full rounded-2xl border border-line bg-surface px-4 py-3 text-lg text-fg placeholder:text-muted focus:border-accent focus:outline-none"
          />
          <p className="mt-2 text-sm text-muted">
            {DISPLAY_NAME_MIN}–{DISPLAY_NAME_MAX} caractere. Nu folosi numele complet.
          </p>
          <div className="mt-auto pt-6">
            <Button type="submit" className="w-full" disabled={name.trim().length < DISPLAY_NAME_MIN}>
              Continuă
            </Button>
          </div>
        </form>
      )}

      {step === 'artists' && (
        <div className="flex flex-1 flex-col">
          <h1 className="text-3xl font-bold">Pe cine asculți?</h1>
          <p className="mt-2 mb-6 text-muted">Te punem în echipă cu oameni din coadă care ascultă aceeași muzică.</p>
          <ArtistPicker value={artists} onChange={setArtists} />
          <div className="sticky bottom-0 mt-auto flex flex-col gap-3 bg-bg pt-6 pb-2">
            <ErrorText>{error}</ErrorText>
            <Button className="w-full" onClick={finish} loading={submitting} disabled={artists.length < ARTISTS_MIN}>
              Intră în QueueUp
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function TicketStep({ onTicket, error }: { onTicket: (t: ParsedTicket) => void; error: string | null }) {
  const [mode, setMode] = useState<'choose' | 'scan' | 'paste' | 'demo'>('choose')
  const [pasted, setPasted] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const accept = (raw: string) => {
    const t = parseTicket(raw)
    if (!t) {
      setLocalError('Codul nu pare un bilet QueueUp (trebuie să înceapă cu QU1.).')
      return
    }
    setLocalError(null)
    onTicket(t)
  }

  return (
    <div className="flex flex-1 flex-col">
      <h1 className="text-3xl font-bold">Scanează biletul</h1>
      <p className="mt-2 text-muted">
        Biletul dovedește festivalul și vârsta. Nu poți schimba grupa de vârstă după aceea.
      </p>

      <div className="mt-6 flex flex-col gap-3">
        <ErrorText>{localError ?? error}</ErrorText>

        {mode === 'scan' && (
          <Suspense fallback={<p className="text-muted">Pornesc camera…</p>}>
            <QrScanner onResult={accept} onClose={() => setMode('choose')} />
          </Suspense>
        )}

        {mode === 'paste' && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              accept(pasted)
            }}
          >
            <textarea
              autoFocus
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={4}
              placeholder="QU1.…"
              className="w-full rounded-2xl border border-line bg-surface px-4 py-3 font-mono text-sm text-fg placeholder:text-muted focus:border-accent focus:outline-none"
              style={{ fontSize: 16 }}
            />
            <Button type="submit" disabled={!pasted.trim()}>
              Folosește codul
            </Button>
            <Button type="button" variant="ghost" onClick={() => setMode('choose')}>
              Înapoi
            </Button>
          </form>
        )}

        {mode === 'demo' && (
          <div className="flex flex-col gap-2">
            {demoTickets.map((d) => (
              <button
                key={d.ticket}
                type="button"
                onClick={() => accept(d.ticket)}
                className="min-h-12 rounded-2xl border border-line bg-surface px-4 py-3 text-left active:bg-surface-2"
              >
                {d.label}
              </button>
            ))}
            <Button type="button" variant="ghost" onClick={() => setMode('choose')}>
              Înapoi
            </Button>
          </div>
        )}

        {mode === 'choose' && (
          <>
            <Button onClick={() => setMode('scan')}>📷 Scanează QR</Button>
            <Button variant="secondary" onClick={() => setMode('paste')}>
              Lipește codul
            </Button>
            {showDemo && (
              <Button variant="secondary" onClick={() => setMode('demo')}>
                Bilet demo
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
