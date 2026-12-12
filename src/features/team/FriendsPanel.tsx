// Prietenii mei: codul meu, cereri de prietenie (primite: Acceptă / Refuză), adăugare după cod (trimite o cerere),
// lista și (dacă am echipă) invitații în echipă.

import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, ErrorState, ErrorText, inputClass, Section, Skeleton } from '../../components/ui'
import { Icon } from '../../components/icons'
import { api } from '../../services/api'
import { TEAM_MAX, type Friend, type FriendRequest, type Profile, type Team, type TeamMember } from '../../types'
import { Avatar } from '../user/Avatar'
import { demoFriendCodes } from './data/bots'
import { ReportSheet } from './ReportSheet'
import { TeammateSheet } from './TeammateSheet'

const SHOW_DEMO_CODES = import.meta.env.VITE_USE_MOCKS !== 'false'
/** cererile de prietenie primite (de la colegi sau după cod): verificăm des, ca să apară repede */
const REQUESTS_POLL_MS = 5000

export function FriendsPanel({ me, team }: { me: Profile; team: Team | null }) {
  const [code, setCode] = useState<string | null>(null)
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [input, setInput] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // după „Adaugă”: cererea a plecat (sau v-ați adăugat reciproc)
  const [notice, setNotice] = useState<string | null>(null)
  const [requests, setRequests] = useState<FriendRequest[]>([])
  const [viewing, setViewing] = useState<TeamMember | null>(null)
  const [reporting, setReporting] = useState<TeamMember | null>(null)
  const navigate = useNavigate()

  const reload = useCallback(
    () =>
      api
        .getFriends()
        .then((list) => {
          setFriends(list)
          setLoadError(false)
        })
        .catch(() => setLoadError(true)),
    [],
  )

  useEffect(() => {
    api.getFriendCode().then(setCode).catch(() => setCode(null))
    reload()
  }, [reload])

  // cererile primite și lista (un coleg poate accepta cererea ta oricând)
  useEffect(() => {
    const poll = () => api.getFriendRequests().then(setRequests).catch(() => {})
    poll()
    const t = setInterval(() => {
      poll()
      reload()
    }, REQUESTS_POLL_MS)
    return () => clearInterval(t)
  }, [reload])

  async function answer(r: FriendRequest, accept: boolean) {
    setBusy(r.user_id)
    setError(null)
    try {
      await api.respondFriendRequest(r.user_id, accept)
      setRequests((list) => list.filter((x) => x.user_id !== r.user_id))
      if (accept) await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut răspunde la cerere.')
    } finally {
      setBusy(null)
    }
  }

  // lista se reîmprospătează când se schimbă echipa (cineva a acceptat, a ieșit etc.)
  useEffect(() => {
    reload()
  }, [team?.members.length, team?.pending_invites.length, reload])

  async function add(value: string) {
    setAdding(true)
    setError(null)
    setNotice(null)
    try {
      const res = await api.addFriend(value)
      setInput('')
      setNotice(
        res.status === 'friends'
          ? `Acum ești prieten cu ${res.display_name}.`
          : `Cerere trimisă lui ${res.display_name}. Apare în listă după ce acceptă.`,
      )
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut adăuga prietenul.')
    } finally {
      setAdding(false)
    }
  }

  async function invite(f: Friend) {
    setBusy(f.user_id)
    setError(null)
    try {
      await api.inviteToTeam(f.user_id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut trimite invitația.')
    } finally {
      setBusy(null)
    }
  }

  async function remove(f: Friend) {
    setBusy(f.user_id)
    setError(null)
    try {
      await api.removeFriend(f.user_id)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : `Nu am putut șterge pe ${f.display_name}.`)
    } finally {
      setBusy(null)
    }
  }

  async function report(m: TeamMember, reason: string) {
    await api.reportUser(m.user_id, reason)
    await api.removeFriend(m.user_id)
    setReporting(null)
    await reload()
  }

  async function copy() {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // unele browsere blochează clipboard-ul; codul rămâne vizibil pe ecran
    }
  }

  const used = team ? team.members.length + team.pending_invites.length : 0
  const full = used >= TEAM_MAX

  return (
    <Section title="Prieteni" description="Ați venit împreună? Schimbați codurile și faceți echipă.">
      <div className="flex flex-col gap-4">
        {requests.length > 0 && (
          <div className="rounded-[22px] bg-surface p-4" aria-live="polite">
            <h3 className="eyebrow">Cereri de prietenie</h3>
            <ul className="mt-2 flex flex-col divide-y divide-line">
              {requests.map((r) => (
                <li key={r.user_id} className="flex flex-col gap-3 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={r.display_name} url={r.avatar_url} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.display_name}</span>
                      <span className="block text-sm text-muted">vrea să fiți prieteni</span>
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      className="min-h-11 flex-1 px-4 py-2 text-sm"
                      loading={busy === r.user_id}
                      onClick={() => answer(r, true)}
                      aria-label={`Acceptă cererea lui ${r.display_name}`}
                    >
                      Acceptă
                    </Button>
                    <Button
                      variant="secondary"
                      className="min-h-11 flex-1 px-4 py-2 text-sm"
                      disabled={busy === r.user_id}
                      onClick={() => answer(r, false)}
                      aria-label={`Refuză cererea lui ${r.display_name}`}
                    >
                      Refuză
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex items-center gap-3 rounded-[22px] bg-surface p-4 pl-5">
          <div className="flex-1">
            <div className="eyebrow">Codul tău</div>
            {code ? (
              <div className="font-mono text-2xl font-semibold tracking-wider">{code}</div>
            ) : (
              <Skeleton className="mt-1 h-7 w-28" />
            )}
          </div>
          <Button variant="secondary" icon={copied ? 'check' : 'copy'} className="min-h-11 px-4 py-2" onClick={copy} disabled={!code}>
            {copied ? 'Copiat' : 'Copiază'}
          </Button>
          <span className="sr-only" aria-live="polite">
            {copied ? 'Codul a fost copiat' : ''}
          </span>
        </div>

        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (input.trim()) add(input)
          }}
        >
          <label htmlFor="friend-code" className="text-sm font-medium">
            Adaugă după cod
          </label>
          <div className="flex gap-2">
            <input
              id="friend-code"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="QU-XXXX"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={8}
              aria-describedby="friend-code-hint"
              className={`min-w-0 flex-1 font-mono uppercase ${inputClass}`}
            />
            <Button type="submit" className="min-h-11 px-4 py-2" loading={adding} disabled={!input.trim()}>
              Adaugă
            </Button>
          </div>
          <p id="friend-code-hint" className="text-xs text-muted">
            Prietenul primește o cerere și o poate accepta sau refuza. Merge doar cu prieteni de la același festival și din
            aceeași grupă de vârstă.
          </p>
          {notice && (
            <p role="status" className="flex items-center gap-2 text-sm text-fg">
              <Icon name="check" className="h-4 w-4 shrink-0 text-accent-ink" />
              {notice}
            </p>
          )}
        </form>

        {SHOW_DEMO_CODES && (
          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer py-2 text-muted hover:text-fg">Coduri de test (doar în modul demo)</summary>
            <ul className="divide-y divide-line border-y border-line">
              {demoFriendCodes(me.festival_id, me.age_group).map((d) => (
                <li key={d.code}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-between text-left hover:text-accent-ink"
                    onClick={() => add(d.code)}
                  >
                    <span className="font-mono">{d.code}</span>
                    <span className="text-muted">{d.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        <ErrorText>{error}</ErrorText>

        {friends === null && !loadError && (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Se încarcă prietenii</span>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-4/5" />
          </div>
        )}
        {loadError && friends === null && (
          <ErrorState title="Nu am putut încărca lista de prieteni." detail="Verifică conexiunea." onRetry={reload} />
        )}
        {friends?.length === 0 && (
          <p className="text-sm text-muted">Încă n-ai adăugat pe nimeni. Trimite-le prietenilor codul tău de mai sus.</p>
        )}
        {friends && friends.length > 0 && (
          <ul className="flex flex-col divide-y divide-line">
            {friends.map((f) => {
              const member = !!team?.members.some((m) => m.user_id === f.user_id)
              const invited = !!team?.pending_invites.some((p) => p.user_id === f.user_id)
              return (
                <li key={f.user_id} className="flex min-h-14 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewing({ user_id: f.user_id, display_name: f.display_name })}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left hover:text-accent-ink"
                    aria-label={`Profilul lui ${f.display_name}`}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold" aria-hidden>
                      {f.display_name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{f.display_name}</span>
                      <span className="block text-xs text-muted">
                        {member ? 'în echipa ta' : invited ? 'invitat, încă n-a răspuns' : f.in_team ? 'are deja echipă' : 'fără echipă'}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/messages/${f.user_id}`)}
                    className="relative inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line px-3.5 text-sm font-medium hover:bg-surface-2"
                    aria-label={f.unread ? `Mesaje cu ${f.display_name}, ${f.unread} necitite` : `Mesaje cu ${f.display_name}`}
                  >
                    Mesaj
                    {!!f.unread && (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold tabular-nums text-on-accent" aria-hidden>
                        {f.unread > 9 ? '9+' : f.unread}
                      </span>
                    )}
                  </button>
                  {team && !member && !invited && !f.in_team && (
                    <Button className="min-h-11 px-4 py-2" disabled={full || !!busy} loading={busy === f.user_id} onClick={() => invite(f)}>
                      Invită
                    </Button>
                  )}
                  {!member && !invited && (
                    <button
                      type="button"
                      aria-label={`Șterge pe ${f.display_name} din prieteni`}
                      className="grid min-h-11 min-w-11 place-items-center rounded-lg text-muted hover:text-fg disabled:opacity-40"
                      disabled={!!busy}
                      onClick={() => remove(f)}
                    >
                      <Icon name="close" className="h-4 w-4" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {team && full && <p className="text-xs text-muted">Echipa e plină: {TEAM_MAX} din {TEAM_MAX} locuri ocupate.</p>}
      </div>

      {viewing && (
        <TeammateSheet
          member={viewing}
          onClose={() => {
            setViewing(null)
            reload()
          }}
          onReport={(m) => {
            setViewing(null)
            setReporting(m)
          }}
        />
      )}
      {reporting && (
        <ReportSheet
          member={reporting}
          note="Îl scoatem și din prietenii tăi."
          onClose={() => setReporting(null)}
          onSubmit={report}
        />
      )}
    </Section>
  )
}
