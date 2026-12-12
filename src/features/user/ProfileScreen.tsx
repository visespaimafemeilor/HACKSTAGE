import { useRef, useState } from 'react'
import { ArtistPicker } from './ArtistPicker'
import { AboutFields, AboutSummary } from './AboutPicker'
import { aboutOf, ALL_FIELDS, fieldsReady, isAboutComplete } from './aboutMe'
import { Avatar } from './Avatar'
import { AvatarCropper } from './AvatarCropper'
import { Button, ErrorText, inputClass, Section, Toggle } from '../../components/ui'
import { Icon } from '../../components/icons'
import { Ticket } from '../../components/Ticket'
import festivals from './data/festivals.json'
import { useSession } from './session'
import { AGE_GROUP_LABEL } from './ticket'
import { api } from '../../services/api'
import { FriendsPanel } from '../team/FriendsPanel'
import { useTeam } from '../team/useTeam'
import {
  ARTISTS_MIN,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  type Festival,
  type ProfileAbout,
  type ProfilePatch,
} from '../../types'

const formatDate = (iso: string) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' })

export function ProfileScreen() {
  const { profile, setProfile, signOut } = useSession()
  const [editing, setEditing] = useState<'name' | 'artists' | 'about' | null>(null)
  const [name, setName] = useState('')
  const [artists, setArtists] = useState<string[]>([])
  const [about, setAbout] = useState<ProfileAbout>(() => aboutOf({}))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  // echipa mea, ca din lista de prieteni să poți invita în echipă și de aici
  const { team } = useTeam()
  // poza aleasă, cât timp o încadrezi (înainte s-o trimitem)
  const [picked, setPicked] = useState<File | null>(null)

  if (!profile) return null
  const festival = (festivals as Festival[]).find((f) => f.id === profile.festival_id)
  const myAbout = aboutOf(profile)
  const aboutDone = isAboutComplete(myAbout)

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

  /** Poza aleasă se încadrează întâi (AvatarCropper), apoi o trimitem: pătrat de 256 px, fără EXIF. */
  function pickPhoto(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = ''
    if (!file) return
    setError(null)
    setPicked(file)
  }

  async function savePhoto(avatar: Blob) {
    setPhotoBusy(true)
    setError(null)
    try {
      setProfile(await api.setAvatar(avatar))
      setPicked(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut salva poza.')
      setPicked(null)
    } finally {
      setPhotoBusy(false)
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

  const editButton = (onClick: () => void, what: string) => (
    <button
      type="button"
      className="min-h-11 shrink-0 rounded-full bg-surface-2 px-4 text-sm font-medium hover:bg-line"
      onClick={onClick}
      aria-label={`Editează ${what}`}
    >
      Editează
    </button>
  )

  return (
    <div className="flex flex-col gap-8">
      {picked && <AvatarCropper file={picked} busy={photoBusy} onCancel={() => setPicked(null)} onDone={savePhoto} />}
      <Ticket
        label="Biletul tău"
        main={
          <>
            <div className="flex items-center justify-between font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-on-accent/65">
              <span>{festival?.name ?? profile.festival_id}</span>
              <span>{festival ? formatDate(festival.starts_on) : ''}</span>
            </div>
            <div className="mt-6 flex items-end gap-4">
              <Avatar name={profile.display_name} url={profile.avatar_url} size={64} className="ring-2 ring-on-accent/80" />
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-on-accent/65">Nume afișat</p>
                <h1 className="page-title mt-1 break-words">{profile.display_name}</h1>
              </div>
            </div>
          </>
        }
        stub={
          <dl className="grid grid-cols-3 gap-3">
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-[0.08em] text-on-accent/65">Vârstă</dt>
              <dd className="display mt-1 text-xl font-semibold">{AGE_GROUP_LABEL[profile.age_group]}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-[0.08em] text-on-accent/65">Bilet</dt>
              <dd className="display mt-1 flex items-center gap-1 text-xl font-semibold">
                <Icon name="check" className="h-5 w-5" />
                Valid
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-[0.08em] text-on-accent/65">Pe hartă</dt>
              <dd className="display mt-1 text-xl font-semibold">{profile.is_ghost ? 'Ascuns' : 'Vizibil'}</dd>
            </div>
          </dl>
        }
      />

      <p className="-mt-4 text-sm text-muted">
        Vezi și joci doar cu oameni din grupa ta de vârstă. Grupa vine de pe bilet și nu se poate schimba.
      </p>

      <ErrorText>{error}</ErrorText>

      <Section
        title="Poza de profil"
        description="Opțională. O văd echipa ta și, dacă joci singur, ceilalți din grupa ta pe hartă și în 1 vs 1. Pune o poză cu care ești ok să te vadă oameni noi."
      >
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label="Alege o poză de profil"
          onChange={(e) => pickPhoto(e.target.files?.[0])}
        />
        <div className="flex gap-2">
          <Button className="flex-1" loading={photoBusy} onClick={() => fileInput.current?.click()}>
            {profile.avatar_url ? 'Schimbă poza' : 'Adaugă poză'}
          </Button>
          {profile.avatar_url && (
            <Button variant="secondary" className="flex-1" disabled={photoBusy} onClick={removePhoto}>
              Șterge poza
            </Button>
          )}
        </div>
      </Section>

      <Section
        title="Nume afișat"
        description="Îl văd colegii de echipă și echipele cu care joci."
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
        ) : null}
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
              <li key={a} className="rounded-full bg-surface-2 px-3.5 py-1.5 text-sm">
                {a}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Despre mine"
        description={
          aboutDone
            ? 'Le vede doar echipa ta. Contează la potrivire, pe lângă artiști.'
            : 'Răspunde la câteva întrebări ca să te potrivim cu oameni pe gustul tău.'
        }
        aside={
          editing !== 'about' &&
          aboutDone &&
          editButton(() => {
            setAbout(myAbout)
            setEditing('about')
          }, 'răspunsurile despre tine')
        }
      >
        {editing === 'about' ? (
          <div className="flex flex-col gap-6">
            <AboutFields fields={ALL_FIELDS} value={about} onChange={setAbout} />
            <div className="sticky bottom-0 flex gap-2 bg-bg py-3">
              <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditing(null)}>
                Anulează
              </Button>
              <Button className="flex-1" loading={saving} disabled={!fieldsReady(ALL_FIELDS, about)} onClick={() => save(about)}>
                Salvează
              </Button>
            </div>
          </div>
        ) : aboutDone ? (
          <AboutSummary about={myAbout} />
        ) : (
          <Button
            className="w-full"
            onClick={() => {
              setAbout(myAbout.languages.length ? myAbout : { ...myAbout, languages: ['ro'] })
              setEditing('about')
            }}
          >
            Completează profilul
          </Button>
        )}
      </Section>

      <FriendsPanel me={profile} team={team} />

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
