import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { ThemeToggle } from './ThemeProvider'
import { Icon } from './icons'
import { BattleInbox } from '../features/battle/ChallengeModal'
import festivals from '../features/user/data/festivals.json'
import { useSession } from '../features/user/session'
import { InboxProvider, useInbox } from '../features/messages/inbox'
import type { Festival } from '../types'

const TABS = [
  { to: '/map', label: 'Hartă', icon: 'map' },
  { to: '/team', label: 'Echipă', icon: 'team' },
  { to: '/messages', label: 'Mesaje', icon: 'chat' },
  { to: '/battle', label: 'Battle', icon: 'battle' },
  { to: '/me', label: 'Profil', icon: 'profile' },
] as const

export function AppShell() {
  return (
    <InboxProvider>
      <Shell />
    </InboxProvider>
  )
}

function Shell() {
  const { total } = useInbox()
  const { pathname } = useLocation()
  const { profile } = useSession()
  const festivalName = (festivals as Festival[]).find((festival) => festival.id === profile?.festival_id)?.name
  const isMap = pathname.startsWith('/map')

  return (
    <div className="app-height flex flex-col">
      <a href="#continut" className="skip-link">
        Sari la conținut
      </a>
      <div className="safe-top mx-auto w-full max-w-md flex-1 px-5 pb-28">
        {!isMap && (
          <header className="app-topbar">
            <Link to="/map" className="app-brand" aria-label="QueueUp, deschide harta">
              <span className="brand-mark" aria-hidden="true">
                Q
              </span>
              <span className="brand-name">QueueUp</span>
            </Link>
            <div className="app-topbar-actions">
              {festivalName && (
                <span className="festival-chip">
                  <span className="live-dot" aria-hidden="true" />
                  {festivalName}
                </span>
              )}
              <ThemeToggle />
            </div>
          </header>
        )}
        <main id="continut" tabIndex={-1} className="outline-none">
          <Outlet />
        </main>
      </div>
      {/* provocările la battle apar pe orice ecran (RT-03) */}
      <BattleInbox />
      <nav aria-label="Navigare principală" className="app-nav safe-bottom fixed inset-x-0 bottom-0 z-[1300]">
        <ul className="mx-auto flex max-w-md px-2">
          {TABS.map((t) => (
            <li key={t.to} className="flex-1">
              <NavLink
                to={t.to}
                className={({ isActive }) =>
                  `app-tab ${isActive || (t.to === '/messages' && pathname.startsWith('/friends/')) ? 'app-tab-active' : ''}`
                }
              >
                <span className="app-tab-icon-wrap">
                  <Icon name={t.icon} className="app-tab-icon" />
                  {t.to === '/messages' && total > 0 && (
                    <span className="app-tab-badge" aria-label={`${total} necitite`}>
                      {total > 9 ? '9+' : total}
                    </span>
                  )}
                </span>
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}

export function Placeholder({ title, task }: { title: string; task: string }) {
  return (
    <div className="flex flex-col gap-2 pt-8 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted">În lucru ({task}).</p>
    </div>
  )
}
