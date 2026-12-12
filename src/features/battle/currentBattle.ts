// Battle-ul la care se uită ecranul Battle, ținut în localStorage ca să-l regăsești dacă schimbi tabul.
// Exportat ca să poată porni un battle și din altă parte (ex. „Provoacă la 1 vs 1” de pe hartă).

import { serverClockOffset } from '../../lib/supabase'
import { api } from '../../services/api'
import { load, save } from '../../services/mock-utils'
import type { BattleGame, BattleMode, BattleSettings, OpenBattle, PlayerMarker } from '../../types'
import { DEFAULT_GAME, DEFAULT_SETTINGS, GAME_OPTIONS, QUESTION_COUNT_OPTIONS, QUESTION_SECONDS_OPTIONS } from './constants'

export const CURRENT_KEY = 'qu.currentBattle'
const SETTINGS_KEY = 'qu.battleSettings'
const GAME_KEY = 'qu.battleGame'

/** Ultimele setări alese pentru provocări (numărul de întrebări, secundele), ca să nu le alegi de fiecare dată. */
export function loadBattleSettings(): BattleSettings {
  const s = load<Partial<BattleSettings> | null>(SETTINGS_KEY, null)
  const total = (QUESTION_COUNT_OPTIONS as readonly number[]).includes(s?.total ?? -1) ? s!.total! : DEFAULT_SETTINGS.total
  const seconds = (QUESTION_SECONDS_OPTIONS as readonly number[]).includes(s?.seconds ?? -1) ? s!.seconds! : DEFAULT_SETTINGS.seconds
  return { total, seconds }
}

export function saveBattleSettings(s: BattleSettings) {
  save(SETTINGS_KEY, { total: s.total, seconds: s.seconds })
  if (s.game) saveBattleGame(s.game)
}

/** Ultimul joc ales (Quiz / Poze), ținut separat de numărul de întrebări și secunde. Implicit quiz. */
export function loadBattleGame(): BattleGame {
  const g = load<string | null>(GAME_KEY, null)
  return (GAME_OPTIONS as readonly string[]).includes(g ?? '') ? (g as BattleGame) : DEFAULT_GAME
}

export function saveBattleGame(g: BattleGame) {
  save(GAME_KEY, g)
}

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

/** 1 vs 1: trimite provocarea (cu ultimele setări alese) și o face battle-ul curent (ecranul Battle o deschide). */
export async function startSoloBattle(
  p: PlayerMarker,
  settings: BattleSettings = { ...loadBattleSettings(), game: loadBattleGame() },
): Promise<CurrentBattle> {
  const battle = await api.challengePlayer(p.user_id, settings)
  const c: CurrentBattle = {
    battleId: battle.id,
    sentAt: Date.now() + serverClockOffset(),
    opponent: { id: p.user_id, name: p.name, avatar: p.avatar_url, color: SOLO_COLOR, size: 1, mode: 'solo' },
  }
  saveCurrentBattle(c)
  return c
}
