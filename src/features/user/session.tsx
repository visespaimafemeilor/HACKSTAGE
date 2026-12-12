import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../../services/api'
import type { Profile } from '../../types'

interface SessionValue {
  profile: Profile | null
  loading: boolean
  /** Nu am putut afla dacă ai cont (fără semnal, server căzut). Nu e același lucru cu „n-ai cont”. */
  failed: boolean
  retry: () => void
  setProfile: (p: Profile | null) => void
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

/** Fără semnal, clientul Supabase tot reîncearcă: după atât arătăm „Nu avem conexiune”. */
const OPEN_TIMEOUT_MS = 8000

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error('TIMEOUT')), ms)
    p.then(resolve, reject).finally(() => window.clearTimeout(t))
  })
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // Contul rămâne salvat pe telefon (sesiunea Supabase / localStorage). Dacă la deschidere nu e
  // semnal, NU te trimitem la onboarding (ai crede că ți-ai pierdut contul): reîncercăm.
  useEffect(() => {
    let alive = true
    withTimeout(api.getSession(), OPEN_TIMEOUT_MS)
      .then((p) => {
        if (!alive) return
        setProfile(p)
        setFailed(false)
        setLoading(false)
      })
      .catch(() => {
        if (!alive) return
        setFailed(true)
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [attempt])

  const retry = useCallback(() => {
    setLoading(true)
    setAttempt((n) => n + 1)
  }, [])

  // reîncercăm singuri când revine semnalul sau când redeschizi aplicația
  useEffect(() => {
    if (!failed) return
    const again = () => document.visibilityState === 'visible' && retry()
    const timer = window.setInterval(again, 8000)
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [failed, retry])

  const signOut = useCallback(async () => {
    await api.signOut()
    setProfile(null)
  }, [])

  const value = useMemo(
    () => ({ profile, loading, failed, retry, setProfile, signOut }),
    [profile, loading, failed, retry, signOut],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession trebuie folosit în <SessionProvider>')
  return ctx
}
