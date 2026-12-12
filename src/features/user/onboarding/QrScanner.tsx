import { Html5Qrcode } from 'html5-qrcode'
import { useEffect, useId, useRef, useState } from 'react'

/** Camera din spate citește un QR. onResult se apelează o singură dată. */
export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const id = 'qr-' + useId().replace(/:/g, '')
  const [error, setError] = useState<string | null>(null)
  const done = useRef(false)
  const cb = useRef(onResult)
  useEffect(() => {
    cb.current = onResult
  }, [onResult])

  useEffect(() => {
    const scanner = new Html5Qrcode(id, { verbose: false })
    let started = false
    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (text) => {
          if (done.current) return
          done.current = true
          cb.current(text)
        },
        () => {},
      )
      .then(() => {
        started = true
      })
      .catch(() => setError('Nu am putut porni camera. Folosește „Bilet demo” sau lipește codul.'))

    return () => {
      if (started) scanner.stop().then(() => scanner.clear()).catch(() => {})
    }
  }, [id])

  return (
    <div className="flex flex-col gap-3">
      <div id={id} className="aspect-square w-full overflow-hidden rounded-[22px] bg-black" />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button type="button" onClick={onClose} className="min-h-11 rounded-full text-muted hover:text-fg">
        Închide camera
      </button>
    </div>
  )
}
