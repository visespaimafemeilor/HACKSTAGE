import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LiveTopic } from '../../lib/realtime'
import { useLive } from '../../lib/useLive'
import { api } from '../../services/api'
import type { Team } from '../../types'

/**
 * Echipa mea, ținută la zi live (RT-06): cineva intră sau iese, apare icebreaker-ul, se schimbă scorul.
 *
 * Ascultă (doar insert / update, vezi src/lib/realtime.ts):
 *   * team_members cu user_id = eu  -> am fost pus într-o echipă (de match_user al altcuiva, de o invitație);
 *   * team_members cu team_id = echipa mea -> a intrat cineva;
 *   * teams cu id = echipa mea      -> icebreaker, scor, și orice intrare / ieșire (triggerul de pe
 *                                      team_members atinge teams.updated_at).
 * La fiecare eveniment re-citește prin api.getMyTeam(), deci forma rămâne Team din types.ts.
 *
 * Doar echipa ta: RLS nu arată profilurile (numele) membrilor altor echipe, deci nu există o formă Team
 * completă pentru o echipă străină. De aceea hook-ul nu primește un teamId, îl află singur.
 */
export function useTeam() {
  const [meId, setMeId] = useState<string | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [teamId, setTeamId] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .getSession()
      .then((p) => alive && setMeId(p?.id ?? null))
      .catch(() => alive && setMeId(null))
      .finally(() => alive && setSessionLoading(false))
    return () => {
      alive = false
    }
  }, [])

  const topics = useMemo<LiveTopic[]>(() => {
    if (!meId) return []
    const t: LiveTopic[] = [{ table: 'team_members', event: 'INSERT', filter: `user_id=eq.${meId}` }]
    if (teamId) {
      t.push({ table: 'team_members', event: 'INSERT', filter: `team_id=eq.${teamId}` })
      t.push({ table: 'teams', event: 'UPDATE', filter: `id=eq.${teamId}` })
    }
    return t
  }, [meId, teamId])

  const fetchTeam = useCallback(async () => {
    const t = await api.getMyTeam()
    setTeamId(t?.id ?? null)
    return t
  }, [])

  const res = useLive<Team | null>(meId ? `team:${meId}:${teamId ?? '-'}` : null, topics, fetchTeam, null)

  // o acțiune din ecran (findTeam, leaveTeam, createTeam) poate seta echipa direct; abonamentul o urmează
  const setTeam = useCallback(
    (t: Team | null) => {
      res.setData(t)
      setTeamId(t?.id ?? null)
    },
    [res.setData], // eslint-disable-line react-hooks/exhaustive-deps
  )

  return {
    team: res.data,
    setTeam,
    loading: sessionLoading || res.loading,
    error: res.error,
    /** informativ: live / polling / ... (UI-ul nu se schimbă) */
    transport: res.transport,
  }
}
