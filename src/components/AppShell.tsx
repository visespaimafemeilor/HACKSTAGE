import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { ThemeToggle } from './ThemeProvider'
import festivals from '../features/user/data/festivals.json'
import { useSession } from '../features/user/session'
import type { Festival } from '../types'

const TABS = [
  { to: '/map', label: 'Hartă', icon: 'map' },
  { to: '/team', label: 'Echipă', icon: 'team' },
  { to: '/battle', label: 'Battle', icon: 'battle' },
  { to: '/me', label: 'Profil', icon: 'profile' },
] as const

export function AppShell() {
  const { pathname } = useLocation()
  const { profile } = useSession()
  const festivalName = (festivals as Festival[]).find((festival) => festival.id === profile?.festival_id)?.name
  const isMap = pathname.startsWith('/map')

  return (
    <div className="app-height flex flex-col">
      <main className="safe-top mx-auto w-full max-w-md flex-1 px-5 pb-28">
        {!isMap && (
          <header className="app-topbar">
            <Link to="/map" className="app-brand" aria-label="QueueUp — deschide harta">
              <span className="brand-mark" aria-hidden="true">
                Q
              </span>
              <span className="brand-copy">
                <span className="brand-name">QueueUp</span>
                <span className="brand-caption">FESTIVAL COMPANION</span>
              </span>
            </Link>
            <div className="app-topbar-actions">
              {festivalName && (
                <span className="festival-chip">
                  <span className="festival-chip-dot" aria-hidden="true" />
                  {festivalName}
                </span>
              )}
              <ThemeToggle />
            </div>
          </header>
        )}
        <Outlet />
      </main>
      <nav className="app-nav safe-bottom fixed inset-x-0 bottom-0">
        <ul className="mx-auto flex max-w-md px-2">
          {TABS.map((t) => (
            <li key={t.to} className="flex-1">
              <NavLink
                to={t.to}
                className={({ isActive }) =>
                  `app-tab ${isActive ? 'app-tab-active' : ''}`
                }
              >
                <NavIcon name={t.icon} />
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}

function NavIcon({ name }: { name: (typeof TABS)[number]['icon'] }) {
  const common = {
    'aria-hidden': true as const,
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    strokeWidth: 1.8,
    viewBox: '0 0 24 24',
  }

  return (
    <svg {...common} className="app-tab-icon">
      {name === 'map' && <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15m6-12v15" /></>}
      {name === 'team' && <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>}
      {name === 'battle' && <path d="m13 2-3 8h7l-6 12 1-9H5l8-11z" />}
      {name === 'profile' && <><circle cx="12" cy="8" r="4" /><path d="M5 21a7 7 0 0 1 14 0" /></>}
    </svg>
  )
}

export function Placeholder({ title, task }: { title: string; task: string }) {
  return (
    <div className="flex flex-col gap-2 pt-8 text-center">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="text-muted">În lucru ({task}).</p>
    </div>
  )
}
