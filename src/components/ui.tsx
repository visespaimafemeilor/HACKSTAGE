import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Icon, type IconName } from './icons'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:brightness-105 active:brightness-95',
  secondary: 'border border-line bg-surface text-fg hover:bg-surface-2 active:bg-surface-2',
  ghost: 'text-muted hover:text-fg active:text-fg',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10 active:bg-danger/10',
}

export function Button({
  variant = 'primary',
  className = '',
  loading,
  icon,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; icon?: IconName }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 py-3 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
    >
      {loading ? <Spinner /> : icon && <Icon name={icon} className="h-[18px] w-[18px]" />}
      {children}
    </button>
  )
}

/** Cerc mic care se rotește; cu prefers-reduced-motion rămâne static (vezi index.css). */
export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`}
    />
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton block ${className}`} />
}

/** Bloc de încărcare cu text pentru cititoarele de ecran și linii skeleton pentru ochi. */
export function LoadingBlock({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div role="status" className="flex flex-col gap-3 py-2">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-7 w-2/3" />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={`h-4 ${i % 2 ? 'w-4/5' : 'w-full'}`} />
      ))}
    </div>
  )
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="flex gap-2 border-l-2 border-danger py-1 pl-3 text-sm text-danger">
      {children}
    </p>
  )
}

/** Eroare cu buton de reîncercare, pentru încărcări care au eșuat. */
export function ErrorState({ title, detail, onRetry }: { title: string; detail?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 border-l-2 border-danger py-1 pl-4">
      <div>
        <p className="font-semibold">{title}</p>
        {detail && <p className="mt-0.5 text-sm text-muted">{detail}</p>}
      </div>
      {onRetry && (
        <Button variant="secondary" icon="refresh" className="min-h-10 px-4 py-2 text-sm" onClick={onRetry}>
          Încearcă din nou
        </Button>
      )}
    </div>
  )
}

/** Stare goală: o iconiță mică, o propoziție care spune ce lipsește și, opțional, ce poți face. */
export function EmptyState({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <Icon name={icon} className="mt-0.5 h-5 w-5 shrink-0 text-muted" />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {children && <div className="mt-1 text-sm text-muted">{children}</div>}
      </div>
    </div>
  )
}

/** Secțiune de pagină: titlu, descriere scurtă, conținut. Se despart prin linie, nu prin carduri. */
export function Section({
  title,
  description,
  aside,
  children,
  className = '',
}: {
  title: ReactNode
  description?: ReactNode
  aside?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <section className={`border-t border-line pt-5 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        </div>
        {aside}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </section>
  )
}

export function Chip({
  selected,
  onClick,
  children,
  label,
}: {
  selected?: boolean
  onClick?: () => void
  children: ReactNode
  label?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!selected}
      aria-label={label}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-[15px] transition-colors ${
        selected
          ? 'border-accent bg-accent/12 text-fg'
          : 'border-line text-muted hover:border-muted hover:text-fg active:bg-surface-2'
      }`}
    >
      {children}
      {selected && <Icon name="close" className="h-3.5 w-3.5" />}
    </button>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-line'}`}
    >
      <span
        className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-[left] ${checked ? 'left-[22px]' : 'left-0.5'}`}
      />
    </button>
  )
}

export const inputClass =
  'min-h-11 w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-fg placeholder:text-muted focus:border-accent focus:outline-none'
