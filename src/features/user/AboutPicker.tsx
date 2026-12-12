// Întrebările „despre tine”: aceleași componente la onboarding și în „Eu”.
import { Chip } from '../../components/ui'
import { Icon } from '../../components/icons'
import type { ProfileAbout } from '../../types'
import {
  ABOUT_LIMITS,
  ABOUT_LISTS,
  ABOUT_QUESTIONS,
  ABOUT_SINGLES,
  ALL_FIELDS,
  labelOf,
  type AboutField,
  type AboutListField,
  type AboutSingleField,
  type Choice,
} from './aboutMe'

/** Alegere multiplă dintr-o listă fixă, cu minim și maxim. */
export function MultiChoice({
  id,
  title,
  hint,
  options,
  value,
  onChange,
  min,
  max,
}: {
  id: string
  title: string
  hint?: string
  options: readonly Choice[]
  value: string[]
  onChange: (v: string[]) => void
  min: number
  max: number
}) {
  const full = value.length >= max
  const ok = value.length >= min
  const toggle = (c: string) => {
    if (value.includes(c)) onChange(value.filter((x) => x !== c))
    else if (!full) onChange([...value, c])
  }
  return (
    <div role="group" className="flex flex-col gap-3" aria-labelledby={`${id}-title`} aria-describedby={`${id}-count`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`${id}-title`} className="text-base font-semibold">
          {title}
        </h2>
        <span
          id={`${id}-count`}
          aria-live="polite"
          className={`inline-flex shrink-0 items-center gap-1 text-sm tabular-nums ${ok ? 'font-semibold text-ok' : 'text-muted'}`}
        >
          {ok && <Icon name="check" className="h-4 w-4" />}
          {value.length} din {max}
        </span>
      </div>
      {hint && <p className="-mt-2 text-sm text-muted">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const selected = value.includes(o.id)
          return (
            <Chip key={o.id} selected={selected} onClick={() => toggle(o.id)} label={selected ? `Scoate ${o.label}` : undefined}>
              {o.label}
            </Chip>
          )
        })}
      </div>
      {full && <p className="text-sm text-accent-2">Ai ales {max}. Scoate una ca să alegi alta.</p>}
    </div>
  )
}

/** O singură alegere, opțională: a doua apăsare pe aceeași o scoate. */
export function SingleChoice({
  id,
  title,
  hint,
  options,
  value,
  onChange,
}: {
  id: string
  title: string
  hint?: string
  options: readonly Choice[]
  value: string | null
  onChange: (v: string | null) => void
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`${id}-title`} className="text-base font-semibold">
          {title}
        </h2>
        <span className="shrink-0 text-sm text-muted">Opțional</span>
      </div>
      {hint && <p className="-mt-2 text-sm text-muted">{hint}</p>}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby={`${id}-title`}>
        {options.map((o) => {
          const selected = value === o.id
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(selected ? null : o.id)}
              className={`inline-flex min-h-10 items-center rounded-full border px-4 text-[15px] transition-colors ${
                selected
                  ? 'border-accent bg-accent font-medium text-on-accent'
                  : 'border-line text-fg/80 hover:border-muted hover:text-fg active:bg-surface-2'
              }`}
            >
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Câmpurile cerute, în ordinea dată; formularul e controlat (value / onChange pe tot obiectul). */
export function AboutFields({
  fields,
  value,
  onChange,
}: {
  fields: AboutField[]
  value: ProfileAbout
  onChange: (v: ProfileAbout) => void
}) {
  return (
    <div className="flex flex-col gap-8">
      {fields.map((f) => {
        const q = ABOUT_QUESTIONS[f]
        if (f in ABOUT_LISTS) {
          const k = f as AboutListField
          return (
            <MultiChoice
              key={k}
              id={`about-${k}`}
              title={q.title}
              hint={q.hint}
              options={ABOUT_LISTS[k]}
              value={value[k]}
              onChange={(v) => onChange({ ...value, [k]: v })}
              min={ABOUT_LIMITS[k].min}
              max={ABOUT_LIMITS[k].max}
            />
          )
        }
        const k = f as AboutSingleField
        return (
          <SingleChoice
            key={k}
            id={`about-${k}`}
            title={q.title}
            hint={q.hint}
            options={ABOUT_SINGLES[k]}
            value={value[k]}
            onChange={(v) => onChange({ ...value, [k]: v })}
          />
        )
      })}
    </div>
  )
}

/** Răspunsurile, doar citite, pentru „Eu”. */
export function AboutSummary({ about }: { about: ProfileAbout }) {
  const rows = ALL_FIELDS.map((f) => ({
    f,
    labels: (f in ABOUT_LISTS
      ? about[f as AboutListField].map((id) => labelOf(ABOUT_LISTS[f as AboutListField], id))
      : [labelOf(ABOUT_SINGLES[f as AboutSingleField], about[f as AboutSingleField])]
    ).filter(Boolean),
  })).filter((r) => r.labels.length)
  if (!rows.length) return null
  return (
    <dl className="flex flex-col gap-4">
      {rows.map(({ f, labels }) => {
        return (
          <div key={f}>
            <dt className="text-sm text-muted">{ABOUT_QUESTIONS[f].title}</dt>
            <dd className="mt-1.5">
              <ul className="flex flex-wrap gap-2">
                {labels.map((l) => (
                  <li key={l} className="rounded-full bg-surface-2 px-3.5 py-1.5 text-sm">
                    {l}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
