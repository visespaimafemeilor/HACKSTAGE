import { useMemo, useState } from 'react'
import allArtists from './data/artists.json'
import { ARTISTS_MAX, ARTISTS_MIN } from '../../types'
import { Chip, inputClass } from '../../components/ui'
import { Icon } from '../../components/icons'

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

export function ArtistPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [query, setQuery] = useState('')
  const full = value.length >= ARTISTS_MAX

  const options = useMemo(() => {
    const q = norm(query.trim())
    const list = (allArtists as string[]).filter((a) => !value.includes(a))
    return q ? list.filter((a) => norm(a).includes(q)) : list
  }, [query, value])

  const toggle = (a: string) => {
    if (value.includes(a)) onChange(value.filter((x) => x !== a))
    else if (!full) onChange([...value, a])
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted">
          Minim {ARTISTS_MIN}, maxim {ARTISTS_MAX}
        </span>
        <span
          aria-live="polite"
          className={`inline-flex items-center gap-1 tabular-nums ${value.length >= ARTISTS_MIN ? 'font-semibold text-ok' : 'text-muted'}`}
        >
          {value.length >= ARTISTS_MIN && <Icon name="check" className="h-4 w-4" />}
          {value.length} din {ARTISTS_MAX} aleși
        </span>
      </div>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Artiști aleși">
          {value.map((a) => (
            <Chip key={a} selected onClick={() => toggle(a)} label={`Scoate ${a}`}>
              {a}
            </Chip>
          ))}
        </div>
      )}

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Caută un artist"
        aria-label="Caută un artist în line-up"
        className={inputClass}
      />

      {full && <p className="text-sm text-accent-2">Ai ales {ARTISTS_MAX} artiști. Scoate unul ca să adaugi altul.</p>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Artiști din line-up">
        {options.map((a) => (
          <Chip key={a} onClick={() => toggle(a)}>
            {a}
          </Chip>
        ))}
        {options.length === 0 && (
          <p className="text-sm text-muted">
            {query.trim() ? `Niciun artist din line-up nu conține „${query.trim()}”.` : 'I-ai ales pe toți.'}
          </p>
        )}
      </div>
    </div>
  )
}
