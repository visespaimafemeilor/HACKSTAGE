import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { Button } from '../../components/ui'
import { Onboarding } from './onboarding/Onboarding'
import { useSession } from './session'

/** Fără semnal la deschidere: contul e tot pe telefon, doar nu l-am putut încărca încă. */
function Offline({ retry, loading }: { retry: () => void; loading: boolean }) {
  return (
    <div role="alert" className="app-height mx-auto grid max-w-md place-items-center px-6 text-center">
      <div className="flex flex-col items-center gap-3">
        <h1 className="page-title">Nu avem conexiune</h1>
        <p className="text-muted">
          Contul tău e salvat pe telefon. Te conectăm imediat ce revine semnalul, nu trebuie să scanezi biletul din nou.
        </p>
        <Button className="mt-3" onClick={retry} disabled={loading}>
          {loading ? 'Încercăm…' : 'Încearcă din nou'}
        </Button>
      </div>
    </div>
  )
}

/** Ecranele din aplicație cer profil; fără profil te trimite la onboarding. */
export function RequireProfile({ children }: { children: ReactNode }) {
  const { profile, loading, failed, retry } = useSession()
  if (failed && !profile) return <Offline retry={retry} loading={loading} />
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
  const { profile, loading, failed, retry } = useSession()
  if (failed && !profile) return <Offline retry={retry} loading={loading} />
  if (loading) return null
  if (profile) return <Navigate to="/me" replace />
  return <Onboarding />
}
