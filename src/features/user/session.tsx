import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../../services/api'
import type { Profile } from '../../types'

interface SessionValue {
  profile: Profile | null
  loading: boolean
  setProfile: (p: Profile | null) => void
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api
      .getSession()
      .then(setProfile)
      .finally(() => setLoading(false))
  }, [])

  const signOut = useCallback(async () => {
    await api.signOut()
    setProfile(null)
  }, [])

  const value = useMemo(() => ({ profile, loading, setProfile, signOut }), [profile, loading, signOut])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession trebuie folosit în <SessionProvider>')
  return ctx
}
