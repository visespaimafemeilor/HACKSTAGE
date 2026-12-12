// Setările alese la provocare și runda care se termină când au răspuns toți (mock, ca pe server).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Profile, Team } from '../../types'
import { EMPTY_ABOUT } from '../user/aboutMe'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
})

const me: Profile = {
  id: 'me-1',
  display_name: 'Ana',
  age_group: '18_plus',
  festival_id: 'nibiru',
  artists: ['Ian', 'Nane', 'Azteca'],
  is_ghost: false,
  ...EMPTY_ABOUT,
}
const team: Team = {
  id: 'team-me',
  name: 'Basul Rebel',
  color: '#E4572E',
  queue_id: 'q',
  age_group: '18_plus',
  score: 0,
  icebreaker: null,
  members: [{ user_id: me.id, display_name: me.display_name }],
  common_artists: [],
  origin: 'matching',
  pending_invites: [],
}

let mock: typeof import('./api.mock.battle')
let settings: typeof import('./currentBattle')

beforeAll(async () => {
  mock = await import('./api.mock.battle')
  settings = await import('./currentBattle')
})

beforeEach(() => {
  vi.restoreAllMocks()
  store.clear()
  store.set('qu.session', JSON.stringify('TID-1'))
  store.set('qu.claims', JSON.stringify({ 'TID-1': me }))
  store.set('qu.teams', JSON.stringify({ [me.id]: team }))
})

async function otherTeam() {
  const markers = await (await import('../map/api.mock.map')).mapMock.getTeamMarkers()
  return markers.find((m) => m.team_id !== team.id)!
}

describe('setările provocării', () => {
  it('cine provoacă alege numărul de întrebări și secundele', async () => {
    const b = await mock.battleMock.challenge((await otherTeam()).team_id, { total: 3, seconds: 10 })
    expect([b.total_q, b.q_seconds]).toEqual([3, 10])
  })

  it('fără setări: 5 întrebări × 15 s', async () => {
    const b = await mock.battleMock.challenge((await otherTeam()).team_id)
    expect([b.total_q, b.q_seconds]).toEqual([5, 15])
  })

  it('în afara limitelor (3–10 întrebări, 5–30 s): BAD_INPUT', async () => {
    const t = (await otherTeam()).team_id
    for (const s of [{ total: 2, seconds: 15 }, { total: 11, seconds: 15 }, { total: 5, seconds: 4 }, { total: 5, seconds: 31 }]) {
      await expect(mock.battleMock.challenge(t, s)).rejects.toMatchObject({ code: 'BAD_INPUT' })
    }
  })

  it('ultimele setări alese se țin minte; valorile necunoscute revin la implicit', () => {
    expect(settings.loadBattleSettings()).toEqual({ total: 5, seconds: 15, game: 'trivia' })
    settings.saveBattleSettings({ total: 7, seconds: 30, game: 'emoji' })
    expect(settings.loadBattleSettings()).toEqual({ total: 7, seconds: 30, game: 'emoji' })
    store.set('qu.battleSettings', JSON.stringify({ total: 99, seconds: 1, game: 'sah' }))
    expect(settings.loadBattleSettings()).toEqual({ total: 5, seconds: 15, game: 'trivia' })
    // setările salvate înainte să existe jocurile
    store.set('qu.battleSettings', JSON.stringify({ total: 3, seconds: 10 }))
    expect(settings.loadBattleSettings()).toEqual({ total: 3, seconds: 10, game: 'trivia' })
  })
})

describe('jocul ales la provocare', () => {
  it('fără joc: trivia; la emoji, întrebările sunt rânduri de emoji cu piese ca variante', async () => {
    const t = (await otherTeam()).team_id
    const trivia = await mock.battleMock.challenge(t)
    expect(trivia.game).toBe('trivia')
    store.delete('qu.battles')

    const b = await mock.battleMock.challenge(t, { total: 10, seconds: 15, game: 'emoji' })
    expect(b.game).toBe('emoji')
    expect((await mock.battleMock.getBattle(b.id)).game).toBe('emoji')
  })

  it('provocarea primită (pe echipe și 1 vs 1) arată jocul și dă întrebări din el', async () => {
    for (const mode of ['team', 'solo'] as const) {
      store.delete('qu.battles')
      const sim = await mock.simulateIncomingChallenge(mode, 'emoji')
      expect([sim.mode, sim.game]).toEqual([mode, 'emoji'])
      expect((await mock.battleMock.getIncomingChallenges())[0].game).toBe('emoji')
      await mock.battleMock.respond(sim.id, true)
      const q = await mock.battleMock.getQuestion(sim.id)
      // emoji, fără litere: fiecare variantă e „Piesă · Artist”
      expect(q.text).not.toMatch(/[a-zA-ZăâîșțĂÂÎȘȚ]/)
      expect(q.options.every((o) => o.includes(' · '))).toBe(true)
    }
  })

  it('un joc necunoscut: BAD_INPUT', async () => {
    const t = (await otherTeam()).team_id
    // @ts-expect-error jocul nu există
    await expect(mock.battleMock.challenge(t, { total: 5, seconds: 15, game: 'sah' })).rejects.toMatchObject({ code: 'BAD_INPUT' })
  })
})

describe('runda se termină când au răspuns toți', () => {
  it('după răspunsul meu (singurul om), nextQuestion trece la întrebarea următoare imediat', async () => {
    const sim = await mock.simulateIncomingChallenge('team')
    const active = await mock.battleMock.respond(sim.id, true)
    const end = new Date(active.q_ends_at!).getTime()

    // au trecut 5 s din runda de 15 s
    const at = end - 10_000
    vi.spyOn(Date, 'now').mockReturnValue(at)

    // fără răspuns: runda continuă
    expect((await mock.battleMock.nextQuestion(sim.id)).current_q).toBe(0)

    await mock.battleMock.submitAnswer(sim.id, 0, 0)
    const after = await mock.battleMock.nextQuestion(sim.id)
    expect(after.current_q).toBe(1)
    expect(after.last_reveal?.idx).toBe(0)
    // runda 2 pornește după reveal (3 s) + 15 s, socotit de la momentul răspunsului, nu de la final
    expect(new Date(after.q_ends_at!).getTime()).toBe(at + 18_000)

    // idempotent
    expect((await mock.battleMock.nextQuestion(sim.id)).current_q).toBe(1)
  })
})
