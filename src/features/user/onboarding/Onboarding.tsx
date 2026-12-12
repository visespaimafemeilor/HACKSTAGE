import { lazy, Suspense, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ThemeToggle } from '../../../components/ThemeProvider'
import { ArtistPicker } from '../ArtistPicker'
import { AboutFields } from '../AboutPicker'
import { EMPTY_ABOUT, fieldsReady, MUSIC_FIELDS, YOU_FIELDS } from '../aboutMe'
import { Button, ErrorText, inputClass } from '../../../components/ui'
import { Icon } from '../../../components/icons'
import { Ticket } from '../../../components/Ticket'
import demoTickets from '../data/demo-tickets.json'

// Online (secret real pe server) biletele demo n-ar trece: le ascundem cu VITE_DEMO_TICKETS=false.
const showDemo = import.meta.env.VITE_DEMO_TICKETS !== 'false'
import festivals from '../data/festivals.json'
import { useSession } from '../session'
import { parseTicket, type ParsedTicket } from '../ticket'
import { api } from '../../../services/api'
import {
  ApiError,
  ARTISTS_MAX,
  ARTISTS_MIN,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  type Festival,
  type ProfileAbout,
} from '../../../types'

/** Model fix de „QR” pentru biletul desenat din primul pas (decorativ). */
const QR_DOTS = [1,1,0,1,0,1, 1,0,1,1,0,0, 0,1,1,0,1,1, 1,0,0,1,1,0].map(Boolean)

const QrScanner = lazy(() => import('./QrScanner').then((m) => ({ default: m.QrScanner })))

type Step = 'ticket' | 'name' | 'artists' | 'music' | 'you'
const STEPS: Step[] = ['ticket', 'name', 'artists', 'music', 'you']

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
  // română bifată din start: aproape toți o vorbesc, dar se poate scoate
  const [about, setAbout] = useState<ProfileAbout>({ ...EMPTY_ABOUT, languages: ['ro'] })
  const [submitting, setSubmitting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const back = () => {
    setError(null)
    setStep(STEPS[Math.max(0, STEPS.indexOf(step) - 1)])
  }

  // Biletul are deja cont (alt telefon, browser șters)? Intri direct, fără întrebări.
  async function enterWithTicket(t: ParsedTicket) {
    if (checking) return
    setError(null)
    setChecking(true)
    try {
      const existing = await api.resumeTicket(t.raw)
      if (existing) {
        setProfile(existing)
        navigate('/me', { replace: true })
        return
      }
      setTicket(t)
      setStep('name')
    } catch (e) {
      const code = e instanceof ApiError ? e.code : ''
      setError(ERROR_TEXT[code] ?? (e instanceof Error ? e.message : 'Ceva n-a mers. Încearcă din nou.'))
    } finally {
      setChecking(false)
    }
  }

  async function finish() {
    if (!ticket) return
    setSubmitting(true)
    setError(null)
    try {
      const profile = await api.claimTicket({ ticket: ticket.raw, displayName: name.trim(), artists, about })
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
      <header className="mb-8 flex items-center gap-3">
        {step !== 'ticket' ? (
          <button
            type="button"
            onClick={back}
            aria-label="Înapoi la pasul anterior"
            className="-ml-2.5 grid min-h-11 min-w-11 place-items-center rounded-lg text-muted hover:text-fg"
          >
            <Icon name="back" className="h-6 w-6" />
          </button>
        ) : (
          <span className="flex items-center gap-2.5">
            <span className="brand-mark" aria-hidden="true">
              Q
            </span>
            <span className="brand-name">QueueUp</span>
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <p className="flex items-center gap-1.5" aria-label={`Pasul ${STEPS.indexOf(step) + 1} din ${STEPS.length}`}>
            {STEPS.map((st, i) => (
              <span
                key={st}
                aria-hidden="true"
                className={`h-1.5 rounded-full transition-[width] ${i === STEPS.indexOf(step) ? 'w-6 bg-accent' : i < STEPS.indexOf(step) ? 'w-1.5 bg-fg' : 'w-1.5 bg-line'}`}
              />
            ))}
          </p>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex flex-1 flex-col">

      {step === 'ticket' && (
        <TicketStep error={error} checking={checking} onTicket={enterWithTicket} />
      )}

      {step === 'name' && ticket && (
        <form
          className="flex flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            setStep('artists')
          }}
        >
          <h1 className="page-title">Cum să-ți spunem?</h1>
          <p className="mt-2 text-muted">
            Bilet pentru <span className="text-fg">{festivalName(ticket.payload.f)}</span>. Numele îl vede echipa
            ta și, dacă joci singur, ceilalți din grupa ta de vârstă.
          </p>
          <label htmlFor="display-name" className="mt-8 text-sm font-medium">
            Nume afișat
          </label>
          <input
            id="display-name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={DISPLAY_NAME_MAX}
            placeholder="Nume sau poreclă"
            autoComplete="nickname"
            aria-describedby="display-name-hint"
            className={`mt-2 text-lg ${inputClass}`}
          />
          <p id="display-name-hint" className="mt-2 text-sm text-muted">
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
          <h1 className="page-title">Pe cine asculți?</h1>
          <p className="mt-2 mb-6 text-muted">
            Alege între {ARTISTS_MIN} și {ARTISTS_MAX} artiști din line-up. Te punem în echipă cu oameni din aceeași coadă care au
            ales măcar unul la fel.
          </p>
          <ArtistPicker value={artists} onChange={setArtists} />
          <div className="sticky bottom-0 mt-auto flex flex-col gap-3 bg-bg pt-6 pb-2">
            <Button className="w-full" onClick={() => setStep('music')} disabled={artists.length < ARTISTS_MIN}>
              Continuă
            </Button>
          </div>
        </div>
      )}

      {step === 'music' && (
        <div className="flex flex-1 flex-col">
          <h1 className="page-title">Ce-ți mai place?</h1>
          <p className="mt-2 mb-8 text-muted">
            Gusturile tale în afară de line-up. Te potrivim mai bine cu oamenii din coadă.
          </p>
          <AboutFields fields={MUSIC_FIELDS} value={about} onChange={setAbout} />
          <div className="sticky bottom-0 mt-auto flex flex-col gap-3 bg-bg pt-6 pb-2">
            <Button className="w-full" onClick={() => setStep('you')} disabled={!fieldsReady(MUSIC_FIELDS, about)}>
              Continuă
            </Button>
          </div>
        </div>
      )}

      {step === 'you' && (
        <div className="flex flex-1 flex-col">
          <h1 className="page-title">Despre tine</h1>
          <p className="mt-2 mb-8 text-muted">
            Le vede doar echipa ta. Le poți schimba oricând din „Eu”.
          </p>
          <AboutFields fields={YOU_FIELDS} value={about} onChange={setAbout} />
          <div className="sticky bottom-0 mt-auto flex flex-col gap-3 bg-bg pt-6 pb-2">
            <ErrorText>{error}</ErrorText>
            <Button className="w-full" onClick={finish} loading={submitting} disabled={!fieldsReady(YOU_FIELDS, about)}>
              Intră în QueueUp
            </Button>
          </div>
        </div>
      )}
      </main>
    </div>
  )
}

function TicketStep({
  onTicket,
  error,
  checking,
}: {
  onTicket: (t: ParsedTicket) => void
  error: string | null
  checking: boolean
}) {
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
      <Ticket
        className="mb-8 rotate-[-2deg]"
        main={
          <div aria-hidden="true">
            <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.08em] text-on-accent/65">
              <span>Bilet de acces</span>
              <span>QU1</span>
            </div>
            <p className="display mt-6 text-3xl font-bold leading-none">Nibiru</p>
            <p className="mt-1 text-sm text-on-accent/70">Începe pe 5 aug 2027</p>
          </div>
        }
        stub={
          <div className="flex items-center justify-between" aria-hidden="true">
            <div className="grid grid-cols-6 gap-[3px]">
              {QR_DOTS.map((on, i) => (
                <span key={i} className={`h-2 w-2 rounded-[2px] ${on ? 'bg-on-accent' : 'bg-on-accent/15'}`} />
              ))}
            </div>
            <span className="font-mono text-xs text-on-accent/70">NB-0042</span>
          </div>
        }
      />
      <h1 className="page-title">Scanează biletul</h1>
      <p className="mt-3 text-muted">
        Codul QR de pe bilet ne spune la ce festival ești și în ce grupă de vârstă (14–15, 16–17 sau 18+). Grupa nu se
        mai poate schimba după aceea.
      </p>
      <p className="mt-2 text-sm text-muted">Ai mai intrat cu biletul ăsta? Te recunoaștem și intri direct în cont.</p>

      <div className="mt-8 flex flex-col gap-3">
        <ErrorText>{localError ?? error}</ErrorText>
        {checking && (
          <p role="status" className="text-muted">
            Verificăm biletul…
          </p>
        )}

        {mode === 'scan' && (
          <Suspense fallback={<p role="status" className="text-muted">Pornesc camera…</p>}>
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
            <label htmlFor="ticket-code" className="text-sm font-medium">
              Codul de pe bilet
            </label>
            <textarea
              id="ticket-code"
              autoFocus
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={4}
              placeholder="QU1.…"
              className={`font-mono ${inputClass}`}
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
          <div className="flex flex-col">
            <p className="mb-2 text-sm text-muted">Bilete de test, ca să vezi aplicația fără un bilet real.</p>
            <ul className="divide-y divide-line border-y border-line">
              {demoTickets.map((d) => (
                <li key={d.ticket}>
                  <button
                    type="button"
                    onClick={() => accept(d.ticket)}
                    className="flex min-h-12 w-full items-center gap-3 py-3 text-left hover:text-accent-ink"
                  >
                    <Icon name="ticket" className="h-5 w-5 shrink-0 text-muted" />
                    {d.label}
                  </button>
                </li>
              ))}
            </ul>
            <Button type="button" variant="ghost" onClick={() => setMode('choose')}>
              Înapoi
            </Button>
          </div>
        )}

        {mode === 'choose' && (
          <>
            <Button icon="camera" onClick={() => setMode('scan')}>
              Scanează codul QR
            </Button>
            <div className={showDemo ? 'grid grid-cols-2 gap-3' : 'flex flex-col'}>
              <Button variant="secondary" icon="clipboard" className="whitespace-nowrap px-3" onClick={() => setMode('paste')}>
                Lipește codul
              </Button>
              {showDemo && (
                <Button variant="secondary" icon="ticket" className="whitespace-nowrap px-3" onClick={() => setMode('demo')}>
                  Bilet demo
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
