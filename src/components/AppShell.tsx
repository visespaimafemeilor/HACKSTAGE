import { NavLink, Outlet } from 'react-router-dom'

const TABS = [
  { to: '/map', label: 'Hartă', icon: '🗺️' },
  { to: '/team', label: 'Echipă', icon: '👥' },
  { to: '/battle', label: 'Battle', icon: '⚡' },
  { to: '/me', label: 'Eu', icon: '🙂' },
]

export function AppShell() {
  return (
    <div className="app-height flex flex-col">
      <main className="safe-top mx-auto w-full max-w-md flex-1 px-5 pb-28">
        <Outlet />
      </main>
      <nav className="safe-bottom fixed inset-x-0 bottom-0 border-t border-line bg-bg/95 backdrop-blur">
        <ul className="mx-auto flex max-w-md">
          {TABS.map((t) => (
            <li key={t.to} className="flex-1">
              <NavLink
                to={t.to}
                className={({ isActive }) =>
                  `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${
                    isActive ? 'text-white' : 'text-muted'
                  }`
                }
              >
                <span className="text-xl leading-none" aria-hidden>
                  {t.icon}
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
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="text-muted">În lucru ({task}).</p>
    </div>
  )
}
