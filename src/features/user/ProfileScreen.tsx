import { useState } from 'react'
import { ArtistPicker } from './ArtistPicker'
import { Button, ErrorText, inputClass, Section, Toggle } from '../../components/ui'
import { Icon } from '../../components/icons'
import festivals from './data/festivals.json'
import { useSession } from './session'
import { AGE_GROUP_LABEL } from './ticket'
import { api } from '../../services/api'
import { ARTISTS_MIN, DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, type Festival, type ProfilePatch } from '../../types'

export function ProfileScreen() {
  const { profile, setProfile, signOut } = useSession()
  const [editing, setEditing] = useState<'name' | 'artists' | null>(null)
  const [name, setName] = useState('')
  const [artists, setArtists] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!profile) return null
  const festival = (festivals as Festival[]).find((f) => f.id === profile.festival_id)

  async function save(patch: ProfilePatch) {
    setSaving(true)
    setError(null)
    try {
      setProfile(await api.updateProfile(patch))
      setEditing(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut salva.')
    } finally {
      setSaving(false)
    }
  }

  const editButton = (onClick: () => void, what: string) => (
    <button
      type="button"
      className="min-h-11 shrink-0 px-1 text-sm font-medium text-accent hover:underline"
      onClick={onClick}
      aria-label={`Editează ${what}`}
    >
      Editează
    </button>
  )

  return (
    <div className="flex flex-col gap-7">
      <header className="flex items-center gap-4">
        <div
          className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-accent text-2xl font-semibold text-white"
          aria-hidden="true"
        >
          {profile.display_name.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-[28px] font-semibold leading-tight tracking-tight">{profile.display_name}</h1>
          <p className="truncate text-muted">{festival?.name ?? profile.festival_id}</p>
        </div>
      </header>

      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted">Grupa de vârstă</dt>
        <dd className="font-medium">{AGE_GROUP_LABEL[profile.age_group]}</dd>
        <dt className="text-muted">Acces</dt>
        <dd className="flex items-center gap-1.5 font-medium">
          <Icon name="check" className="h-4 w-4 text-ok" />
          Bilet verificat
        </dd>
        <dd className="col-span-2 mt-1 text-muted">
          Vezi și joci doar cu oameni din grupa ta de vârstă. Grupa vine de pe bilet și nu se poate schimba.
        </dd>
      </dl>

      <ErrorText>{error}</ErrorText>

      <Section
        title="Nume afișat"
        description={editing === 'name' ? 'Îl văd doar colegii de echipă și echipele cu care joci.' : undefined}
        aside={
          editing !== 'name' &&
          editButton(() => {
            setName(profile.display_name)
            setEditing('name')
          }, 'numele afișat')
        }
      >
        {editing === 'name' ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              save({ display_name: name.trim() })
            }}
          >
            <label htmlFor="edit-name" className="sr-only">
              Nume afișat
            </label>
            <input
              id="edit-name"
              autoFocus
              value={name}
              maxLength={DISPLAY_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditing(null)}>
                Anulează
              </Button>
              <Button type="submit" className="flex-1" loading={saving} disabled={name.trim().length < DISPLAY_NAME_MIN}>
                Salvează
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-muted">{profile.display_name}</p>
        )}
      </Section>

      <Section
        title="Artiștii mei"
        description={`${profile.artists.length} aleși. După ei te potrivim cu oameni din coadă.`}
        aside={
          editing !== 'artists' &&
          editButton(() => {
            setArtists(profile.artists)
            setEditing('artists')
          }, 'artiștii')
        }
      >
        {editing === 'artists' ? (
          <div className="flex flex-col gap-4">
            <ArtistPicker value={artists} onChange={setArtists} />
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditing(null)}>
                Anulează
              </Button>
              <Button
                className="flex-1"
                loading={saving}
                disabled={artists.length < ARTISTS_MIN}
                onClick={() => save({ artists })}
              >
                Salvează
              </Button>
            </div>
          </div>
        ) : (
          <ul className="flex flex-wrap gap-x-2 gap-y-2">
            {profile.artists.map((a) => (
              <li key={a} className="rounded-full border border-line px-3 py-1 text-sm">
                {a}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Ghost mode"
        description="Nu apari pe hartă și nu ești pus în echipe noi cu necunoscuți."
        aside={<Toggle label="Ghost mode" checked={profile.is_ghost} onChange={(v) => save({ is_ghost: v })} />}
      />

      <Section title="Cont" description="Poți intra din nou oricând cu același bilet.">
        <Button variant="danger" className="w-full" onClick={signOut}>
          Ieși din cont
        </Button>
      </Section>
    </div>
  )
}
