import { useEffect, useState } from 'react'
import { api } from '../../services/api'
import type { Team } from '../../types'

/**
 * Echipa mea, ținută la zi live: o citește o dată, apoi ascultă onTeam (Realtime pe backend,
 * evenimente locale în mock). Când cineva intră sau apare icebreaker-ul, ecranul se schimbă singur.
 */
export function useTeam() {
  const [team, setTeam] = useState<Team | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    api
      .getMyTeam()
      .then((t) => alive && setTeam(t))
      .finally(() => alive && setLoading(false))
    const unsubscribe = api.onTeam((t) => alive && setTeam(t))
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  return { team, setTeam, loading }
}
