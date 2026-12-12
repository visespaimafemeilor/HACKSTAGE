import { Html5Qrcode } from 'html5-qrcode'
import { useEffect, useId, useRef, useState } from 'react'

/** De ce n-a pornit camera, spus pe înțeles. */
function cameraError(err: unknown): string {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'Camera merge doar pe https (de ex. queueup-alpha.vercel.app). Aici scanează dintr-o poză sau lipește codul.'
  }
  const name = (err as { name?: string })?.name ?? String(err)
  if (/NotAllowed|Permission/i.test(name)) {
    return 'Nu ai dat voie la cameră. Permite camera din setările browserului sau scanează dintr-o poză.'
  }
  if (/NotFound|Overconstrained/i.test(name)) return 'Nu am găsit o cameră. Scanează dintr-o poză sau lipește codul.'
  if (/NotReadable|TrackStart/i.test(name)) return 'Camera e folosită de altă aplicație. Închide-o și încearcă din nou.'
  return 'Nu am putut porni camera. Scanează dintr-o poză sau lipește codul.'
}

/**
 * Citește QR-ul de pe bilet: live cu camera din spate (doar pe https) sau dintr-o poză (merge peste tot,
 * și pe http). onResult se apelează o singură dată.
 */
export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const base = 'qr-' + useId().replace(/:/g, '')
  const liveId = `${base}-live`
  const fileId = `${base}-file`
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const done = useRef(false)
  const cb = useRef(onResult)
  // getUserMedia există doar în context sigur (https sau localhost); pe http rămâne doar poza
  const liveAvailable = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia
  useEffect(() => {
    cb.current = onResult
  }, [onResult])

  const finish = (text: string) => {
    if (done.current) return
    done.current = true
    cb.current(text)
  }

  useEffect(() => {
    if (!liveAvailable) return
    const scanner = new Html5Qrcode(liveId, { verbose: false })
    let cancelled = false
    // Pornirea e asincronă: dacă ecranul se închide (sau React montează de două ori în dev) înainte să
    // pornească, o oprim după ce pornește. Altfel camera rămâne deschisă și a doua pornire eșuează pe iPhone.
    const starting = scanner
      .start(
        { facingMode: 'environment' },
        {
          fps: 10,
          // Cerem o imagine pătrată, cât caseta. Dacă telefonul nu poate, arătăm imaginea întreagă (vezi caseta de
          // mai jos): decupată, pătratul de scanare stătea centrat pe imaginea întreagă, adică mult sub centrul a ce
          // vedeai, iar codul ținut „la mijloc” nu era citit niciodată.
          videoConstraints: { facingMode: 'environment', aspectRatio: { ideal: 1 } },
          qrbox: (w, h) => {
            const side = Math.floor(Math.min(w, h) * 0.75)
            return { width: side, height: side }
          },
        },
        (text) => {
          if (cancelled) return
          finish(text)
        },
        () => {},
      )
      .then(() => true)
      .catch((err: unknown) => {
        if (!cancelled) setError(cameraError(err))
        return false
      })

    return () => {
      cancelled = true
      void starting.then((started) => {
        if (!started) return
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => {})
      })
    }
    // finish folosește doar ref-uri
  }, [liveId, liveAvailable])

  const fromPhoto = async (file: File | undefined) => {
    if (!file) return
    setReading(true)
    setError(null)
    try {
      const text = await new Html5Qrcode(fileId, { verbose: false }).scanFile(file, false)
      finish(text)
    } catch {
      setError('N-am găsit un cod QR în poză. Fă poza mai de aproape, cu tot codul în cadru și fără reflexii.')
    } finally {
      setReading(false)
    }
  }

  const shownError = error ?? (liveAvailable ? null : cameraError(null))

  return (
    <div className="flex flex-col gap-3">
      {liveAvailable && (
        <div id={liveId} className="min-h-60 w-full overflow-hidden rounded-[22px] bg-black [&_video]:block" />
      )}
      <div id={fileId} hidden />
      {shownError && (
        <p role="alert" className="text-sm text-danger">
          {shownError}
        </p>
      )}
      <label className="flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-line px-4 font-medium hover:bg-surface-2">
        {reading ? 'Citesc poza…' : 'Scanează dintr-o poză'}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          disabled={reading}
          onChange={(e) => {
            void fromPhoto(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      <button type="button" onClick={onClose} className="min-h-11 rounded-full text-muted hover:text-fg">
        Închide camera
      </button>
    </div>
  )
}
