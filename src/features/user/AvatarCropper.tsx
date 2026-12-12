import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react'
import { Button, ErrorText } from '../../components/ui'
import { cropAvatar } from './avatarImage'
import { CROP_MAX_ZOOM, cropRect, cropTransform, initialCrop, panCrop, zoomCrop, type Crop, type Size } from './avatarCrop'

interface Props {
  file: File
  busy?: boolean
  onCancel: () => void
  /** Avatarul gata decupat (JPEG pătrat, max 256 px, fără EXIF). */
  onDone: (avatar: Blob) => void
}

type Loaded = { bitmap: ImageBitmap; url: string; size: Size }

/**
 * Încadrezi poza înainte s-o pui: o tragi cu degetul, faci zoom cu două degete (sau rotița / slider-ul),
 * iar cercul arată exact ce ajunge în avatar.
 */
export function AvatarCropper({ file, busy, onCancel, onDone }: Props) {
  const [img, setImg] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [crop, setCrop] = useState<Crop | null>(null)
  const [view, setView] = useState(0)
  const [making, setMaking] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())

  // poza: bitmap pentru decupare (orientarea din EXIF e deja aplicată), URL pentru previzualizare
  useEffect(() => {
    let alive = true
    let loaded: Loaded | null = null
    if (!file.type.startsWith('image/')) {
      Promise.resolve().then(() => alive && setLoadError('Alege o imagine.'))
      return () => {
        alive = false
      }
    }
    createImageBitmap(file)
      .then((bitmap) => {
        if (!alive) return bitmap.close()
        const size = { w: bitmap.width, h: bitmap.height }
        loaded = { bitmap, url: URL.createObjectURL(file), size }
        setImg(loaded)
        setCrop(initialCrop(size))
      })
      .catch(() => alive && setLoadError('Nu am putut deschide poza. Încearcă alt fișier (JPEG sau PNG).'))
    return () => {
      alive = false
      if (loaded) {
        loaded.bitmap.close()
        URL.revokeObjectURL(loaded.url)
      }
    }
  }, [file])

  // cercul are lățimea ecranului (max 360 px)
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(() => setView(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Escape închide; focusul intră în dialog o singură dată, la deschidere
  const cancelLatest = useRef(onCancel)
  useEffect(() => {
    cancelLatest.current = onCancel
  })
  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && cancelLatest.current()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const ready = img && crop && view > 0
  const update = (fn: (size: Size, c: Crop) => Crop) => {
    if (img) setCrop((c) => (c ? fn(img.size, c) : c))
  }

  function local(e: { clientX: number; clientY: number }) {
    const r = stage.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, local(e))
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(e.pointerId)
    if (!prev || !view) return
    const now = local(e)
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p)
    pointers.current.set(e.pointerId, now)

    if (others.length === 0) {
      update((size, c) => panCrop(size, c, now.x - prev.x, now.y - prev.y, view))
      return
    }
    // două degete: zoom cât s-a depărtat degetul ăsta de celălalt, ținând pe loc mijlocul dintre ele
    const o = others[0]
    const before = Math.hypot(prev.x - o.x, prev.y - o.y)
    const after = Math.hypot(now.x - o.x, now.y - o.y)
    if (before < 1) return
    const mid = { x: (now.x + o.x) / 2, y: (now.y + o.y) / 2 }
    update((size, c) => {
      const zoomed = zoomCrop(size, c, (c.zoom * after) / before, view, mid.x, mid.y)
      // și mijlocul se mișcă odată cu degetele
      return panCrop(size, zoomed, (now.x - prev.x) / 2, (now.y - prev.y) / 2, view)
    })
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId)
  }

  function onWheel(e: WheelEvent<HTMLDivElement>) {
    if (!view) return
    const p = local(e)
    update((size, c) => zoomCrop(size, c, c.zoom * Math.exp(-e.deltaY * 0.0015), view, p.x, p.y))
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!view) return
    const step = e.shiftKey ? 40 : 10
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    if (moves[e.key]) {
      e.preventDefault()
      const [dx, dy] = moves[e.key]
      update((size, c) => panCrop(size, c, dx, dy, view))
    } else if (e.key === '+' || e.key === '=') {
      update((size, c) => zoomCrop(size, c, c.zoom * 1.15, view))
    } else if (e.key === '-') {
      update((size, c) => zoomCrop(size, c, c.zoom / 1.15, view))
    }
  }

  async function done() {
    if (!img || !crop) return
    setMaking(true)
    try {
      onDone(await cropAvatar(img.bitmap, cropRect(img.size, crop)))
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Nu am putut procesa poza.')
    } finally {
      setMaking(false)
    }
  }

  const t = ready ? cropTransform(img.size, crop, view) : null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="crop-title"
      className="app-height safe-top safe-bottom fixed inset-0 z-[1500] flex flex-col bg-bg"
    >
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-5 pb-5">
        <div className="flex items-center justify-between">
          <h2 id="crop-title" className="text-2xl font-semibold tracking-tight">
            Încadrează poza
          </h2>
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="min-h-11 px-2 text-sm text-muted hover:text-fg"
          >
            Anulează
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">Trage poza ca s-o muți. Apropie sau depărtează două degete pentru zoom.</p>

        <div className="mt-6 flex flex-1 flex-col items-center justify-center">
          <div
            ref={stage}
            tabIndex={0}
            aria-label="Poza de profil. Săgețile o mută, + și - fac zoom."
            className="relative aspect-square w-full max-w-[360px] cursor-grab touch-none overflow-hidden rounded-[22px] bg-surface outline-none select-none focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
            onKeyDown={onKeyDown}
          >
            {t && img && (
              <img
                src={img.url}
                alt=""
                draggable={false}
                className="pointer-events-none absolute max-w-none"
                style={{ left: t.left, top: t.top, width: t.width, height: t.height }}
              />
            )}
            {!ready && !loadError && (
              <p role="status" className="absolute inset-0 grid place-items-center text-sm text-muted">
                Deschidem poza…
              </p>
            )}
            {/* cercul: în afara lui e întunecat, înăuntru e exact avatarul */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] ring-2 ring-white/80"
            />
          </div>

          <label className="mt-6 flex w-full max-w-[360px] items-center gap-3 text-sm text-muted">
            <span aria-hidden="true">−</span>
            <input
              type="range"
              aria-label="Zoom"
              min={1}
              max={CROP_MAX_ZOOM}
              step={0.01}
              value={crop?.zoom ?? 1}
              disabled={!ready}
              onChange={(e) => update((size, c) => zoomCrop(size, c, Number(e.target.value), view || 1))}
              className="flex-1 accent-accent"
            />
            <span aria-hidden="true">+</span>
          </label>
        </div>

        <ErrorText>{loadError}</ErrorText>
        <Button className="mt-4 w-full" onClick={done} disabled={!ready} loading={making || busy}>
          Folosește poza
        </Button>
      </div>
    </div>
  )
}
