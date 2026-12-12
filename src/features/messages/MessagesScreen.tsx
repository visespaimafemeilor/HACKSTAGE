// Tab-ul Mesaje: sus grupul echipei, dedesubt conversațiile private cu prietenii.

import { Link } from 'react-router-dom'
import { Icon } from '../../components/icons'
import { Avatar } from '../user/Avatar'
import { useInbox } from './inbox'

const time = (iso: string) => new Date(iso).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })

const newLabel = (n: number) => (n === 1 ? 'Un mesaj nou' : `${n} mesaje noi`)

function Badge({ n }: { n: number }) {
  if (!n) return null
  return (
    <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-accent px-1.5 text-xs font-semibold tabular-nums text-on-accent">
      {n > 9 ? '9+' : n}
    </span>
  )
}

const rowClass = 'flex min-h-16 items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-surface-2'

export function MessagesScreen() {
  const { ready, team, teamLast, teamUnread, friends } = useInbox()

  return (
    <div className="flex flex-col gap-8">
      <h1 className="page-title">Mesaje</h1>

      <section aria-labelledby="group-title" className="flex flex-col gap-2">
        <h2 id="group-title" className="eyebrow">
          Echipa ta
        </h2>
        {team ? (
          <Link
            to="/messages/team"
            className={`${rowClass} bg-surface`}
            aria-label={`Chatul echipei ${team.name}${teamUnread ? `, ${newLabel(teamUnread)}` : ''}`}
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white" style={{ background: team.color }} aria-hidden>
              <Icon name="team" className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2">
                <span className={`truncate ${teamUnread ? 'font-semibold' : 'font-medium'}`}>{team.name}</span>
                {teamLast && <span className="ml-auto shrink-0 text-[11px] text-muted">{time(teamLast.created_at)}</span>}
              </span>
              <span className={`block truncate text-sm ${teamUnread ? 'text-fg' : 'text-muted'}`}>
                {teamLast
                  ? `${teamLast.is_me ? 'Tu' : teamLast.display_name}: ${teamLast.body}`
                  : `Grup · ${team.members.length} membri · niciun mesaj încă`}
              </span>
            </span>
            <Badge n={teamUnread} />
          </Link>
        ) : (
          <div className="rounded-2xl bg-surface p-4 text-sm text-muted">
            {ready ? (
              <>
                Nu ești în nicio echipă încă. Când intri într-una, chatul de grup apare aici.{' '}
                <Link to="/team" className="font-medium text-fg underline underline-offset-2">
                  Caută o echipă
                </Link>
              </>
            ) : (
              'Se încarcă…'
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="dm-title" className="flex flex-col gap-2">
        <h2 id="dm-title" className="eyebrow">
          Prieteni
        </h2>
        {friends.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {friends.map((f) => (
              <li key={f.user_id}>
                <Link
                  to={`/messages/${f.user_id}`}
                  className={rowClass}
                  aria-label={f.unread ? `Mesaje cu ${f.display_name}, ${f.unread} necitite` : `Mesaje cu ${f.display_name}`}
                >
                  <Avatar name={f.display_name} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate ${f.unread ? 'font-semibold' : 'font-medium'}`}>{f.display_name}</span>
                    <span className={`block truncate text-sm ${f.unread ? 'text-fg' : 'text-muted'}`}>
                      {f.unread ? newLabel(f.unread) : 'Conversație privată'}
                    </span>
                  </span>
                  <Badge n={f.unread ?? 0} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-2xl bg-surface p-4 text-sm text-muted">
            {ready ? (
              <>
                Nu ai încă prieteni pe QueueUp. Îi adaugi după cod, din{' '}
                <Link to="/me" className="font-medium text-fg underline underline-offset-2">
                  Profil
                </Link>
                , sau din profilul unui coleg de echipă.
              </>
            ) : (
              'Se încarcă…'
            )}
          </div>
        )}
      </section>
    </div>
  )
}
