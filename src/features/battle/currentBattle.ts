// Battle-ul la care se uită ecranul Battle, ținut în localStorage ca să-l regăsești dacă schimbi tabul.
// Exportat ca să poată porni un battle și din altă parte (ex. „Provoacă la 1 vs 1” de pe hartă).

import { serverClockOffset } from '../../lib/supabase'
import { api } from '../../services/api'
import { load, save } from '../../services/mock-utils'
import type { BattleMode, OpenBattle, PlayerMarker } from '../../types'

export const CURRENT_KEY = 'qu.currentBattle'

/** Cine e de partea cealaltă: o echipă sau un jucător (1 vs 1). */
export interface Opponent {
  /** id-ul echipei sau, la 1 vs 1, al jucătorului */
  id: string
  name: string
  color: string
  size: number
  mode: BattleMode
  /** 1 vs 1: poza adversarului, dacă are */
  avatar?: string | null
}

export interface CurrentBattle {
  battleId: string
  opponent: Opponent
  /** provocare trimisă de mine: când (ora serverului, ms), ca să deosebim „a expirat” de „a refuzat” */
  sentAt?: number
}

export const SOLO_COLOR = '#E2358E'

export function loadCurrentBattle(): CurrentBattle | null {
  const c = load<(CurrentBattle & { opponent: Partial<Opponent> & { team_id?: string } }) | null>(CURRENT_KEY, null)
  if (!c) return null
  // forma veche (doar echipe): opponent.team_id
  const o = c.opponent
  return { battleId: c.battleId, sentAt: c.sentAt, opponent: { id: o.id ?? o.team_id ?? '', name: o.name ?? '', color: o.color ?? SOLO_COLOR, size: o.size ?? 1, mode: o.mode ?? 'team', avatar: o.avatar ?? null } }
}

/** Evenimentul trimis când se schimbă battle-ul curent (ex. acceptat din ChallengeModal, pe alt ecran). */
export const CURRENT_EVENT = 'qu:current-battle'

export function saveCurrentBattle(c: CurrentBattle | null) {
  const before = localStorage.getItem(CURRENT_KEY)
  if (c) save(CURRENT_KEY, c)
  else localStorage.removeItem(CURRENT_KEY)
  if (localStorage.getItem(CURRENT_KEY) !== before) window.dispatchEvent(new Event(CURRENT_EVENT))
}

/** Battle-ul curent dintr-un OpenBattle (provocare acceptată, battle pornit de un coleg). */
export function currentFromOpen(b: OpenBattle): CurrentBattle {
  const o = b.opponent
  return {
    battleId: b.id,
    opponent: { id: o.id, name: o.name, color: o.color, size: o.size, mode: b.mode ?? 'team', avatar: o.avatar_url },
  }
}

/** 1 vs 1: trimite provocarea și o face battle-ul curent (ecranul Battle o deschide). */
export async function startSoloBattle(p: PlayerMarker): Promise<CurrentBattle> {
  const battle = await api.challengePlayer(p.user_id)
  const c: CurrentBattle = {
    battleId: battle.id,
    sentAt: Date.now() + serverClockOffset(),
    opponent: { id: p.user_id, name: p.name, avatar: p.avatar_url, color: SOLO_COLOR, size: 1, mode: 'solo' },
  }
  saveCurrentBattle(c)
  return c
}
