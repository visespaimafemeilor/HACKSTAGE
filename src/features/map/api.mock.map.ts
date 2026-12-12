// Mock pentru hartă (FE-05/06). Înlocuiește schițele cu date din JSON.
//
// getTeamMarkers e completat deja, pentru că îl folosește și lobby-ul de battle (lista echipelor
// pe care le poți provoca). Pozițiile x, y sunt provizorii până la queues.json (PA-01).

import type { Api } from '../../services/api'
import { delay, load, notImplemented } from '../../services/mock-utils'
import type { AgeGroup, FestivalId, Team, TeamMarker } from '../../types'
import { currentProfile } from '../user/api.mock.user'

export type MapApi = Pick<Api, 'joinQueue' | 'getQueueDensity' | 'getTeamMarkers'>

/** Echipe de boți, câte 4 pentru fiecare festival și grupă (ca team_markers filtrat prin RLS). */
const BOT_TEAMS: { name: string; color: string; size: number; x: number; y: number }[] = [
  { name: 'Corul din Spate', color: '#29B6F6', size: 4, x: 820, y: 410 },
  { name: 'Bass Bandits', color: '#7CB342', size: 5, x: 1310, y: 640 },
  { name: 'Ritmul Mării', color: '#FFB300', size: 3, x: 560, y: 900 },
  { name: 'Ecoul Nopții', color: '#AB47BC', size: 6, x: 1580, y: 300 },
]

export function botTeamId(festival: FestivalId, group: AgeGroup, i: number) {
  return `botteam-${festival}-${group}-${i}`
}

export const mapMock: MapApi = {
  joinQueue: notImplemented('joinQueue'),
  getQueueDensity: async () => [],

  async getTeamMarkers() {
    await delay(150)
    const me = currentProfile()
    if (!me) return []
    // 14–15 ani: pe hartă nu apar oameni (regula „fără hartă cu persoane”); lobby-ul folosește
    // aceeași listă, deci și ei văd echipele din grupa lor ca să le poată provoca.
    const markers: TeamMarker[] = BOT_TEAMS.map((t, i) => ({
      team_id: botTeamId(me.festival_id, me.age_group, i),
      name: t.name,
      color: t.color,
      x: t.x,
      y: t.y,
      size: t.size,
    }))
    const mine = load<Record<string, Team>>('qu.teams', {})[me.id]
    if (mine) markers.push({ team_id: mine.id, name: mine.name, color: mine.color, x: 1240, y: 615, size: mine.members.length })
    return markers
  },
}
