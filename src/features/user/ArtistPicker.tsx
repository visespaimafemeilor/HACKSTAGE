import { useMemo, useState } from 'react'
import allArtists from './data/artists.json'
import { ARTISTS_MAX, ARTISTS_MIN } from '../../types'
import { Chip } from '../../components/ui'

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
        <span className={value.length >= ARTISTS_MIN ? 'font-semibold text-ok' : 'text-muted'}>
          {value.length}/{ARTISTS_MAX}
        </span>
      </div>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Artiști aleși">
          {value.map((a) => (
            <Chip key={a} selected onClick={() => toggle(a)}>
              {a} ✕
            </Chip>
          ))}
        </div>
      )}

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Caută un artist"
        className="min-h-11 w-full rounded-2xl border border-line bg-surface px-4 py-3 text-white placeholder:text-muted focus:border-accent focus:outline-none"
      />

      {full && <p className="text-sm text-accent-2">Ai ales {ARTISTS_MAX} artiști. Scoate unul ca să adaugi altul.</p>}

      <div className="flex flex-wrap gap-2">
        {options.map((a) => (
          <Chip key={a} onClick={() => toggle(a)}>
            {a}
          </Chip>
        ))}
        {options.length === 0 && <p className="text-sm text-muted">Niciun artist găsit.</p>}
      </div>
    </div>
  )
}
