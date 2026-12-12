import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { Onboarding } from './onboarding/Onboarding'
import { useSession } from './session'

/** Ecranele din aplicație cer profil; fără profil te trimite la onboarding. */
export function RequireProfile({ children }: { children: ReactNode }) {
  const { profile, loading } = useSession()
  if (loading)
    return (
      <div role="status" className="app-height grid place-items-center text-sm text-muted">
        Îți deschidem profilul…
      </div>
    )
  if (!profile) return <Navigate to="/onboarding" replace />
  return children
}

export function OnboardingRoute() {
  const { profile, loading } = useSession()
  if (loading) return null
  if (profile) return <Navigate to="/me" replace />
  return <Onboarding />
}
