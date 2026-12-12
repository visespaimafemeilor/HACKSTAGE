// Provocarea primită pe mock (RT-03): simulată, apare în getIncomingChallenges / getOpenBattles,
// se acceptă sau se refuză prin respond, exact ca pe server.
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

beforeAll(async () => {
  mock = await import('./api.mock.battle')
})

beforeEach(() => {
  store.clear()
  store.set('qu.session', JSON.stringify('TID-1'))
  store.set('qu.claims', JSON.stringify({ 'TID-1': me }))
  store.set('qu.teams', JSON.stringify({ [me.id]: team }))
})

describe('provocare primită (mock)', () => {
  it('pe echipe: apare cu adversarul și countdown-ul, iar Accept pornește battle-ul', async () => {
    const sim = await mock.simulateIncomingChallenge('team')
    expect(sim.my_side).toBe('b')
    expect(sim.team_b).toBe(team.id)

    const incoming = await mock.battleMock.getIncomingChallenges()
    expect(incoming.map((b) => b.id)).toEqual([sim.id])
    const c = incoming[0]
    expect(c.status).toBe('pending')
    expect(c.opponent.name).toBeTruthy()
    expect(c.opponent.size).toBeGreaterThan(0)
    const left = new Date(c.expires_at!).getTime() - Date.now()
    expect(left).toBeGreaterThan(55_000)
    expect(left).toBeLessThanOrEqual(60_000)

    // o provocare primită nu se acceptă singură (doar boții pe care îi provoci tu acceptă singuri)
    expect((await mock.battleMock.nextQuestion(sim.id)).status).toBe('pending')

    const after = await mock.battleMock.respond(sim.id, true)
    expect(after.status).toBe('active')
    expect(after.q_ends_at).not.toBeNull()
    // acum e un battle activ, nu o provocare
    expect(await mock.battleMock.getIncomingChallenges()).toEqual([])
    const open = await mock.battleMock.getOpenBattles()
    expect(open).toHaveLength(1)
    expect(open[0]).toMatchObject({ id: sim.id, status: 'active', my_side: 'b', expires_at: null })
    // repetat (doi colegi apasă Accept): același battle, fără eroare
    expect((await mock.battleMock.respond(sim.id, true)).status).toBe('active')
  })

  it('Refuz: provocarea dispare', async () => {
    const sim = await mock.simulateIncomingChallenge('team')
    expect((await mock.battleMock.respond(sim.id, false)).status).toBe('declined')
    expect(await mock.battleMock.getIncomingChallenges()).toEqual([])
    expect(await mock.battleMock.getOpenBattles()).toEqual([])
  })

  it('expiră după 60 s fără răspuns, iar respond dă BAD_INPUT', async () => {
    const sim = await mock.simulateIncomingChallenge('team')
    const t0 = Date.now()
    const spy = vi.spyOn(Date, 'now').mockReturnValue(t0 + 61_000)
    try {
      expect(await mock.battleMock.getIncomingChallenges()).toEqual([])
      await expect(mock.battleMock.respond(sim.id, true)).rejects.toMatchObject({ code: 'BAD_INPUT' })
      expect((await mock.battleMock.getBattle(sim.id)).status).toBe('declined')
    } finally {
      spy.mockRestore()
    }
  })

  it('cine a provocat nu poate răspunde în locul celui provocat', async () => {
    const markers = await (await import('../map/api.mock.map')).mapMock.getTeamMarkers()
    const target = markers.find((m) => m.team_id !== team.id)!
    const sent = await mock.battleMock.challenge(target.team_id)
    await expect(mock.battleMock.respond(sent.id, true)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const open = await mock.battleMock.getOpenBattles()
    expect(open[0]).toMatchObject({ id: sent.id, my_side: 'a', status: 'pending' })
    expect(open[0].opponent).toMatchObject({ id: target.team_id, name: target.name, color: target.color })
  })

  it('1 vs 1: provocarea primită are jucătorul ca adversar', async () => {
    store.set('qu.teams', JSON.stringify({}))
    const sim = await mock.simulateIncomingChallenge('solo')
    expect(sim.mode).toBe('solo')
    expect(sim.team_b).toBe(me.id)
    expect(sim.opponent.size).toBe(1)
    expect((await mock.battleMock.respond(sim.id, true)).status).toBe('active')
  })
})
