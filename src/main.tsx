import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { ProjectorScreen } from './features/battle/ProjectorScreen'
import { battleRoutes } from './features/battle/routes'
import { mapRoutes } from './features/map/routes'
import { teamRoutes } from './features/team/routes'
import { messagesRoutes } from './features/messages/routes'
import { OnboardingRoute, RequireProfile } from './features/user/guards'
import { userRoutes } from './features/user/routes'
import { SessionProvider } from './features/user/session'
import { ThemeProvider } from './components/ThemeProvider'
import './index.css'
import { startPwaUpdates } from './lib/pwaUpdate'

const appRoutes = [...mapRoutes, ...teamRoutes, ...messagesRoutes, ...battleRoutes, ...userRoutes]

startPwaUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <SessionProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/onboarding" element={<OnboardingRoute />} />
            {/* ecranul de proiector (RT-07): fără AppShell, fără onboarding obligatoriu */}
            <Route path="/projector" element={<ProjectorScreen />} />
            <Route
              element={
                <RequireProfile>
                  <AppShell />
                </RequireProfile>
              }
            >
              {appRoutes.map((r) => (
                <Route key={r.path} path={r.path} element={r.element} />
              ))}
            </Route>
            <Route path="*" element={<Navigate to="/me" replace />} />
          </Routes>
        </BrowserRouter>
      </SessionProvider>
    </ThemeProvider>
  </StrictMode>,
)
