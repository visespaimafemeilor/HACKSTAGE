// Bilet cu perforație: partea de sus (date principale) și cotorul (detalii).
// Crestăturile laterale se aliniază cu perforația, măsurând înălțimea părții de sus.

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'

export function Ticket({
  main,
  stub,
  tone = 'accent',
  className = '',
  label,
}: {
  main: ReactNode
  stub: ReactNode
  tone?: 'accent' | 'surface'
  className?: string
  label?: string
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const root = rootRef.current
    const top = mainRef.current
    if (!root || !top) return
    const update = () => root.style.setProperty('--notch-y', `${top.offsetHeight}px`)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(top)
    return () => ro.disconnect()
  }, [])

  const colors = tone === 'accent' ? 'bg-accent text-on-accent' : 'bg-surface text-fg'

  return (
    <div
      ref={rootRef}
      role={label ? 'group' : undefined}
      aria-label={label}
      className={`ticket ${colors} ${className}`}
      style={{ '--notch-y': '70%' } as CSSProperties}
    >
      <div ref={mainRef} className="px-6 pt-6 pb-6">
        {main}
      </div>
      <span className="ticket-perf" aria-hidden="true" />
      <div className="px-6 pt-5 pb-5">{stub}</div>
    </div>
  )
}
