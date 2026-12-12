// Prietenii mei: codul meu, adăugare după cod, lista și (dacă am echipă) invitații în echipă.

import { useCallback, useEffect, useState } from 'react'
import { Button, ErrorText } from '../../components/ui'
import { api } from '../../services/api'
import { TEAM_MAX, type Friend, type Profile, type Team } from '../../types'
import { demoFriendCodes } from './data/bots'

const SHOW_DEMO_CODES = import.meta.env.VITE_USE_MOCKS !== 'false'

export function FriendsPanel({ me, team }: { me: Profile; team: Team | null }) {
  const [code, setCode] = useState<string | null>(null)
  const [friends, setFriends] = useState<Friend[]>([])
  const [input, setInput] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(() => api.getFriends().then(setFriends).catch(() => {}), [])

  useEffect(() => {
    api.getFriendCode().then(setCode)
    reload()
  }, [reload])

  // lista se reîmprospătează când se schimbă echipa (cineva a acceptat, a ieșit etc.)
  useEffect(() => {
    reload()
  }, [team?.members.length, team?.pending_invites.length, reload])

  async function add(value: string) {
    setAdding(true)
    setError(null)
    try {
      await api.addFriend(value)
      setInput('')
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
    } finally {
      setBusy(null)
    }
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
    <section className="flex flex-col gap-4 rounded-3xl bg-surface p-4">
      <div>
        <h2 className="font-semibold">Prieteni</h2>
        <p className="text-sm text-muted">Ai venit cu gașca? Schimbați codurile și faceți echipă împreună.</p>
      </div>

      <div className="flex items-center gap-3 rounded-2xl bg-bg p-3">
        <div className="flex-1">
          <div className="text-xs text-muted">Codul tău</div>
          <div className="font-mono text-2xl font-black tracking-widest">{code ?? '…'}</div>
        </div>
        <Button variant="secondary" className="min-h-11 px-4 py-2" onClick={copy}>
          {copied ? 'Copiat' : 'Copiază'}
        </Button>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (input.trim()) add(input)
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Codul prietenului (QU-XXXX)"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={8}
          className="min-h-11 min-w-0 flex-1 rounded-2xl border border-line bg-bg px-4 py-3 font-mono uppercase text-white placeholder:font-sans placeholder:normal-case focus:border-accent focus:outline-none"
        />
        <Button type="submit" className="min-h-11 px-4 py-2" loading={adding} disabled={!input.trim()}>
          Adaugă
        </Button>
      </form>

      <p className="-mt-2 text-xs text-muted">
        Poți adăuga doar prieteni de la același festival și din aceeași grupă de vârstă cu tine.
      </p>

      {SHOW_DEMO_CODES && (
        <details className="rounded-2xl border border-dashed border-line p-3 text-sm">
          <summary className="cursor-pointer text-muted">Coduri de test (doar în modul demo)</summary>
          <div className="mt-2 flex flex-col gap-1">
            {demoFriendCodes(me.festival_id, me.age_group).map((d) => (
              <button
                key={d.code}
                type="button"
                className="flex min-h-11 items-center justify-between rounded-xl px-2 text-left active:bg-surface-2"
                onClick={() => add(d.code)}
              >
                <span className="font-mono">{d.code}</span>
                <span className="text-muted">{d.label}</span>
              </button>
            ))}
          </div>
        </details>
      )}

      <ErrorText>{error}</ErrorText>

      {friends.length === 0 ? (
        <p className="text-center text-sm text-muted">Încă nu ai prieteni adăugați.</p>
      ) : (
        <ul className="flex flex-col">
          {friends.map((f) => {
            const member = !!team?.members.some((m) => m.user_id === f.user_id)
            const invited = !!team?.pending_invites.some((p) => p.user_id === f.user_id)
            return (
              <li key={f.user_id} className="flex min-h-14 items-center gap-3 border-b border-line/60 last:border-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 font-bold" aria-hidden>
                  {f.display_name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{f.display_name}</span>
                  <span className="block text-xs text-muted">
                    {member ? 'în echipa ta' : invited ? 'invitat · așteaptă răspuns' : f.in_team ? 'are deja echipă' : 'liber'}
                  </span>
                </span>
                {team && !member && !invited && !f.in_team && (
                  <Button className="min-h-11 px-4 py-2" disabled={full || !!busy} loading={busy === f.user_id} onClick={() => invite(f)}>
                    Invită
                  </Button>
                )}
                {!member && !invited && (
                  <button
                    type="button"
                    aria-label={`Șterge pe ${f.display_name} din prieteni`}
                    className="min-h-11 px-2 text-muted active:text-white"
                    disabled={!!busy}
                    onClick={() => remove(f)}
                  >
                    ✕
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {team && full && <p className="text-center text-xs text-muted">Echipa e plină ({TEAM_MAX} din {TEAM_MAX}).</p>}
    </section>
  )
}
