import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-white active:brightness-90 disabled:opacity-40',
  secondary: 'bg-surface-2 text-white border border-line active:bg-line disabled:opacity-40',
  ghost: 'text-muted active:text-white disabled:opacity-40',
  danger: 'bg-transparent text-danger border border-danger/40 active:bg-danger/10',
}

export function Button({
  variant = 'primary',
  className = '',
  loading,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={`min-h-11 rounded-2xl px-5 py-3 text-base font-semibold transition ${VARIANTS[variant]} ${className}`}
    >
      {loading ? 'Se încarcă…' : children}
    </button>
  )
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
      {children}
    </p>
  )
}

export function Chip({
  selected,
  onClick,
  children,
}: {
  selected?: boolean
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!selected}
      className={`min-h-11 rounded-full border px-4 text-[15px] transition ${
        selected ? 'border-accent bg-accent/20 text-white' : 'border-line bg-surface text-muted active:bg-surface-2'
      }`}
    >
      {children}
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
      className={`relative h-8 w-14 shrink-0 rounded-full transition ${checked ? 'bg-accent' : 'bg-line'}`}
    >
      <span
        className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${checked ? 'left-7' : 'left-1'}`}
      />
    </button>
  )
}
