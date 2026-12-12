import { useRef, useState } from 'react'
import { ArtistPicker } from './ArtistPicker'
import { Avatar } from './Avatar'
import { resizeAvatar } from './avatarImage'
import { Button, ErrorText, Toggle } from '../../components/ui'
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
  const [photoBusy, setPhotoBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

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

  /** Poza: o micșorăm pe telefon (256 px, fără EXIF), apoi o trimitem. */
  async function changePhoto(file: File | undefined) {
    if (!file) return
    setPhotoBusy(true)
    setError(null)
    try {
      setProfile(await api.setAvatar(await resizeAvatar(file)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut salva poza.')
    } finally {
      setPhotoBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function removePhoto() {
    setPhotoBusy(true)
    setError(null)
    try {
      setProfile(await api.removeAvatar())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut șterge poza.')
    } finally {
      setPhotoBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="pt-1">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">Contul tău</p>
        <h1 className="mt-1 text-3xl font-black tracking-tight">Profil de festival</h1>
        <p className="mt-1 text-sm text-muted">Detaliile pe care le folosește QueueUp pentru a te conecta.</p>
      </header>

      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-surface-2 via-surface to-surface p-5 shadow-xl shadow-black/20">
        <div className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-accent/10 blur-2xl" />
        <div className="relative flex items-center gap-4">
          <Avatar name={profile.display_name} url={profile.avatar_url} size={64} className="shadow-lg shadow-accent/20" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-bold">{profile.display_name}</h2>
            <p className="mt-0.5 truncate text-sm text-muted">{festival?.name ?? profile.festival_id}</p>
          </div>
        </div>
        <div className="relative mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ok/10 px-3 py-1.5 text-xs font-semibold text-ok">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
            Acces prin bilet
          </span>
          <span className="rounded-full bg-surface-2 px-3 py-1.5 text-xs font-semibold text-fg/80">
            {AGE_GROUP_LABEL[profile.age_group]}
          </span>
          <p className="w-full text-xs leading-relaxed text-muted">
            Vezi și joci doar cu oameni din aceeași grupă de vârstă.
          </p>
        </div>
      </section>

      <ErrorText>{error}</ErrorText>

      <section className="rounded-3xl bg-surface p-4">
        <h2 className="font-semibold">Poza de profil</h2>
        <p className="mt-1 text-sm text-muted">
          Opțională. O văd echipa ta și, dacă joci singur, ceilalți din grupa ta pe hartă și în 1 vs 1. Pune o poză
          cu care ești ok să te vadă oameni noi.
        </p>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => changePhoto(e.target.files?.[0])}
        />
        <div className="mt-3 flex gap-2">
          <Button className="flex-1" loading={photoBusy} onClick={() => fileInput.current?.click()}>
            {profile.avatar_url ? 'Schimbă poza' : 'Adaugă poză'}
          </Button>
          {profile.avatar_url && (
            <Button variant="secondary" className="flex-1" disabled={photoBusy} onClick={removePhoto}>
              Șterge poza
            </Button>
          )}
        </div>
      </section>

      <section className="rounded-3xl bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Nume afișat</h2>
          {editing !== 'name' && (
            <button
              type="button"
              className="min-h-11 px-2 text-accent"
              onClick={() => {
                setName(profile.display_name)
                setEditing('name')
              }}
            >
              Editează
            </button>
          )}
        </div>
        {editing === 'name' ? (
          <form
            className="mt-2 flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              save({ display_name: name.trim() })
            }}
          >
            <input
              autoFocus
              value={name}
              maxLength={DISPLAY_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              className="min-h-11 w-full rounded-2xl border border-line bg-bg px-4 py-3 text-fg focus:border-accent focus:outline-none"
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
          <p className="mt-1 text-muted">{profile.display_name}</p>
        )}
      </section>

      <section className="rounded-3xl bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Artiștii mei</h2>
          {editing !== 'artists' && (
            <button
              type="button"
              className="min-h-11 px-2 text-accent"
              onClick={() => {
                setArtists(profile.artists)
                setEditing('artists')
              }}
            >
              Editează
            </button>
          )}
        </div>
        {editing === 'artists' ? (
          <div className="mt-2 flex flex-col gap-4">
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
          <div className="mt-2 flex flex-wrap gap-2">
            {profile.artists.map((a) => (
              <span key={a} className="rounded-full bg-surface-2 px-3 py-1.5 text-sm">
                {a}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="flex items-center gap-4 rounded-3xl bg-surface p-4">
        <div className="flex-1">
          <h2 className="font-semibold">Ghost mode</h2>
          <p className="text-sm text-muted">Nu apari pe hartă și nu ești pus în echipe noi.</p>
        </div>
        <Toggle label="Ghost mode" checked={profile.is_ghost} onChange={(v) => save({ is_ghost: v })} />
      </section>

      <Button variant="danger" onClick={signOut}>
        Ieși din cont
      </Button>
      <p className="-mt-3 text-center text-xs text-muted">Poți intra din nou cu același bilet.</p>
    </div>
  )
}
