// Profilul unui coleg de echipă (fereastră de jos): poza, artiștii, ce i-a plăcut la onboarding și
// butonul de prietenie. Datele vin doar de la get_teammate_profile, deci doar colegii din echipa ta.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, ErrorText, Skeleton } from '../../components/ui'
import { api } from '../../services/api'
import type { ProfileAbout, TeamMember, TeammateProfile } from '../../types'
import { Avatar } from '../user/Avatar'
import { ABOUT_LISTS, ABOUT_SINGLES, labelOf, type AboutListField, type AboutSingleField } from '../user/aboutMe'

const POLL_MS = 4000

/** Etichete scurte, la persoana a treia (întrebările de la onboarding sunt la persoana a doua). */
const ABOUT_ROWS: { field: AboutListField | AboutSingleField; label: string }[] = [
  { field: 'genres', label: 'Genuri' },
  { field: 'festival_vibe', label: 'La concert' },
  { field: 'interests', label: 'Îi place' },
  { field: 'looking_for', label: 'Caută' },
  { field: 'languages', label: 'Vorbește' },
  { field: 'social_style', label: 'Cu oamenii' },
  { field: 'play_style', label: 'La battle' },
]

function aboutValues(p: ProfileAbout, field: AboutListField | AboutSingleField): string[] {
  if (field in ABOUT_LISTS) {
    const list = ABOUT_LISTS[field as AboutListField]
    return p[field as AboutListField].map((id) => labelOf(list, id)).filter(Boolean)
  }
  const label = labelOf(ABOUT_SINGLES[field as AboutSingleField], p[field as AboutSingleField])
  return label ? [label] : []
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Ceva n-a mers. Încearcă din nou.')

export function TeammateSheet({
  member,
  inChat = false,
  onClose,
  onReport,
}: {
  member: TeamMember
  /** deschis din conversația privată cu el: fără butonul „Trimite mesaj” */
  inChat?: boolean
  onClose: () => void
  onReport: (member: TeamMember) => void
}) {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<TeammateProfile | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const load = useCallback(
    () =>
      api
        .getTeammateProfile(member.user_id)
        .then((p) => {
          setProfile(p)
          setLoadError(null)
        })
        .catch((e) => setLoadError(errorText(e))),
    [member.user_id],
  )

  // starea prieteniei se poate schimba din partea cealaltă (acceptă, trimite și el o cerere)
  useEffect(() => {
    load()
    const t = setInterval(load, POLL_MS)
    return () => clearInterval(t)
  }, [load])

  // Escape închide; focusul intră în dialog și se întoarce unde era la închidere
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])

  async function act(run: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await run()
      await load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const name = profile?.display_name ?? member.display_name
  const about = profile ? ABOUT_ROWS.map((r) => ({ ...r, values: aboutValues(profile, r.field) })).filter((r) => r.values.length) : []

  return (
    <div className="fixed inset-0 z-[1400] flex items-end bg-black/50" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="teammate-title"
        className="safe-bottom mx-auto flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-[26px] bg-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-4 px-5 pt-5">
          <Avatar name={name} url={profile?.avatar_url} size={64} />
          <div className="min-w-0 flex-1">
            <p className="eyebrow">{profile?.friend_status === 'friends' ? 'Prieten pe QueueUp' : 'Coleg de echipă'}</p>
            <h2 id="teammate-title" className="truncate text-2xl font-semibold tracking-tight">
              {name}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="min-h-11 px-2 text-sm text-muted hover:text-fg">
            Închide
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-5 overflow-y-auto px-5 pb-5">
          {loadError && !profile && <ErrorText>{loadError}</ErrorText>}
          {!profile && !loadError && (
            <div role="status" className="flex flex-col gap-3">
              <span className="sr-only">Se încarcă profilul</span>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-8 w-4/5" />
              <Skeleton className="h-8 w-3/5" />
            </div>
          )}

          {profile && (
            <>
              <FriendAction profile={profile} busy={busy} act={act} />
              {profile.friend_status === 'friends' && !inChat && (
                <Button variant="secondary" onClick={() => navigate(`/messages/${profile.user_id}`)}>
                  Trimite mesaj
                </Button>
              )}
              <ErrorText>{error}</ErrorText>

              <section aria-labelledby="tm-artists">
                <h3 id="tm-artists" className="eyebrow">
                  Artiști
                </h3>
                {profile.common_artists.length > 0 && (
                  <p className="mt-1 text-sm text-muted">
                    Ascultați amândoi {profile.common_artists.length === 1 ? 'un artist' : `${profile.common_artists.length} artiști`}.
                  </p>
                )}
                <ul className="mt-2 flex flex-wrap gap-2">
                  {profile.artists.map((a) => {
                    const common = profile.common_artists.includes(a)
                    return (
                      <li
                        key={a}
                        className={`rounded-full px-3.5 py-1.5 text-sm ${common ? 'bg-accent font-medium text-on-accent' : 'bg-surface-2'}`}
                      >
                        {a}
                        {common && <span className="sr-only"> (îl asculți și tu)</span>}
                      </li>
                    )
                  })}
                </ul>
              </section>

              {about.length > 0 && (
                <section aria-labelledby="tm-about">
                  <h3 id="tm-about" className="eyebrow">
                    Despre {name}
                  </h3>
                  <dl className="mt-2 flex flex-col divide-y divide-line">
                    {about.map((r) => (
                      <div key={r.field} className="flex gap-3 py-2.5">
                        <dt className="w-24 shrink-0 text-sm text-muted">{r.label}</dt>
                        <dd className="text-sm">{r.values.join(', ')}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
            </>
          )}

          <button
            type="button"
            className="self-start text-sm text-muted underline underline-offset-2 hover:text-fg"
            onClick={() => onReport(member)}
          >
            Raportează pe {name}
          </button>
        </div>
      </div>
    </div>
  )
}

function FriendAction({
  profile,
  busy,
  act,
}: {
  profile: TeammateProfile
  busy: boolean
  act: (run: () => Promise<unknown>) => Promise<void>
}) {
  const id = profile.user_id
  switch (profile.friend_status) {
    case 'friends':
      return (
        <p className="rounded-2xl bg-surface-2 px-4 py-3 text-sm">
          <span className="font-semibold">Sunteți prieteni pe QueueUp.</span>{' '}
          <span className="text-muted">Rămâneți în lista de prieteni și după festival.</span>
        </p>
      )
    case 'sent':
      return (
        <Button variant="secondary" icon="check" disabled>
          Cerere trimisă
        </Button>
      )
    case 'received':
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm">{profile.display_name} vrea să fiți prieteni.</p>
          <div className="flex gap-2">
            <Button className="flex-1" loading={busy} onClick={() => act(() => api.respondFriendRequest(id, true))}>
              Acceptă
            </Button>
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => act(() => api.respondFriendRequest(id, false))}>
              Refuză
            </Button>
          </div>
        </div>
      )
    default:
      return (
        <Button icon="team" loading={busy} onClick={() => act(() => api.sendFriendRequest(id))}>
          Adaugă prieten
        </Button>
      )
  }
}
