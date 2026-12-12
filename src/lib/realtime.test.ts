import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  live,
  matches,
  mockDriver,
  emitMockChange,
  type ChannelStatus,
  type LiveChange,
  type LiveDriver,
  type LiveEnv,
  type LiveTopic,
  type Transport,
} from './realtime'

/** Driver fals: ține minte canalele deschise și lasă testul să le schimbe statusul. */
function fakeDriver() {
  const opened: {
    name: string
    topics: LiveTopic[]
    closed: boolean
    status: (s: ChannelStatus) => void
    change: (c: LiveChange) => void
  }[] = []
  const driver: LiveDriver = {
    open(name, topics, onChange, onStatus) {
      const ch = { name, topics, closed: false, status: onStatus, change: onChange }
      opened.push(ch)
      return { close: () => void (ch.closed = true) }
    },
  }
  const last = () => opened[opened.length - 1]
  return { driver, opened, last }
}

function fakeEnv() {
  let hidden = false
  let off = false
  const vis = new Set<() => void>()
  const online = new Set<() => void>()
  const env: LiveEnv = {
    isHidden: () => hidden,
    onVisibilityChange: (cb) => (vis.add(cb), () => vis.delete(cb)),
    onOnline: (cb) => (online.add(cb), () => online.delete(cb)),
    forcedOff: () => off,
  }
  return {
    env,
    setHidden(h: boolean) {
      hidden = h
      vis.forEach((cb) => cb())
    },
    goOnline: () => online.forEach((cb) => cb()),
    forceOff: (v: boolean) => (off = v),
    listeners: () => vis.size + online.size,
  }
}

const topics: LiveTopic[] = [{ table: 'teams', event: 'UPDATE', filter: 'id=eq.t1' }]

function start(extra: { forcedOff?: boolean; hidden?: boolean } = {}) {
  const d = fakeDriver()
  const e = fakeEnv()
  if (extra.forcedOff) e.forceOff(true)
  if (extra.hidden) e.setHidden(true)
  const refresh = vi.fn()
  const transports: Transport[] = []
  const stop = live({ name: 'test', topics, refresh, onTransport: (t) => transports.push(t), driver: d.driver, env: e.env })
  return { ...d, ...e, refresh, transports, stop, transport: () => transports[transports.length - 1] }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('live(): canal realtime', () => {
  it('citește la pornire, apoi la SUBSCRIBED (resincronizare), apoi la fiecare eveniment; fără polling', () => {
    const s = start()
    expect(s.refresh).toHaveBeenCalledTimes(1)
    expect(s.transport()).toBe('connecting')
    s.last().status('SUBSCRIBED')
    expect(s.transport()).toBe('live')
    expect(s.refresh).toHaveBeenCalledTimes(2)
    s.last().change({ table: 'teams', event: 'UPDATE', row: { id: 't1' } })
    expect(s.refresh).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(30_000)
    expect(s.refresh).toHaveBeenCalledTimes(3) // live = fără polling
    s.stop()
  })

  it('dă canalului topicurile primite', () => {
    const s = start()
    expect(s.last().topics).toEqual(topics)
    s.stop()
  })
})

describe('live(): rezerva pe polling', () => {
  it('fără SUBSCRIBED în 5 s: polling la 2 s, apoi reîncearcă în fundal', () => {
    const s = start()
    vi.advanceTimersByTime(4999)
    expect(s.transport()).toBe('connecting')
    vi.advanceTimersByTime(1)
    expect(s.transport()).toBe('polling')
    expect(s.opened[0].closed).toBe(true)
    const afterSwitch = s.refresh.mock.calls.length
    vi.advanceTimersByTime(2000)
    expect(s.refresh.mock.calls.length).toBe(afterSwitch + 1)
    vi.advanceTimersByTime(2000)
    expect(s.refresh.mock.calls.length).toBe(afterSwitch + 2)
    // reîncercarea (după 5 s) deschide un canal nou, fără să oprească polling-ul
    vi.advanceTimersByTime(1000)
    expect(s.opened).toHaveLength(2)
    expect(s.transport()).toBe('polling')
    s.stop()
  })

  it.each<ChannelStatus>(['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'])('%s: trece imediat pe polling', (status) => {
    const s = start()
    s.last().status(status)
    expect(s.transport()).toBe('polling')
    expect(s.opened[0].closed).toBe(true)
    s.stop()
  })

  it('când reîncercarea reușește: polling-ul se oprește și se re-citește o dată', () => {
    const s = start()
    s.last().status('CHANNEL_ERROR')
    vi.advanceTimersByTime(5000) // reîncercare
    expect(s.opened).toHaveLength(2)
    const before = s.refresh.mock.calls.length
    s.last().status('SUBSCRIBED')
    expect(s.transport()).toBe('live')
    expect(s.refresh.mock.calls.length).toBe(before + 1)
    vi.advanceTimersByTime(20_000)
    expect(s.refresh.mock.calls.length).toBe(before + 1)
    s.stop()
  })

  it('reîncercările se răresc: 5 s, 10 s, 20 s, apoi plafon 30 s', () => {
    const s = start()
    s.last().status('CHANNEL_ERROR')
    const opensAt: number[] = []
    let t = 0
    for (let i = 0; i < 5; i++) {
      const n = s.opened.length
      while (s.opened.length === n) {
        vi.advanceTimersByTime(1000)
        t += 1000
      }
      opensAt.push(t)
      s.last().status('TIMED_OUT')
    }
    const gaps = opensAt.map((v, i) => v - (opensAt[i - 1] ?? 0))
    expect(gaps).toEqual([5000, 10000, 20000, 30000, 30000])
    s.stop()
  })

  it('evenimentele unui canal vechi sunt ignorate', () => {
    const s = start()
    const old = s.last()
    old.status('CHANNEL_ERROR')
    const before = s.refresh.mock.calls.length
    old.change({ table: 'teams', event: 'UPDATE', row: { id: 't1' } })
    old.status('SUBSCRIBED')
    expect(s.refresh.mock.calls.length).toBe(before)
    expect(s.transport()).toBe('polling')
    s.stop()
  })

  it('evenimentul online reconectează imediat, fără să aștepte reîncercarea', () => {
    const s = start()
    s.last().status('CHANNEL_ERROR')
    expect(s.opened).toHaveLength(1)
    s.goOnline()
    expect(s.opened).toHaveLength(2)
    s.stop()
  })

  it("localStorage qu.realtime = 'off': direct polling, fără canal", () => {
    const s = start({ forcedOff: true })
    expect(s.opened).toHaveLength(0)
    expect(s.transport()).toBe('polling')
    vi.advanceTimersByTime(4000)
    expect(s.refresh).toHaveBeenCalledTimes(3)
    s.stop()
  })
})

describe('live(): tab ascuns și cleanup', () => {
  it('tab ascuns: închide canalul și oprește polling-ul; la revenire re-citește și se reconectează', () => {
    const s = start()
    s.last().status('CHANNEL_ERROR') // pe polling
    s.setHidden(true)
    expect(s.transport()).toBe('paused')
    expect(s.opened.every((c) => c.closed)).toBe(true)
    const before = s.refresh.mock.calls.length
    vi.advanceTimersByTime(60_000)
    expect(s.refresh.mock.calls.length).toBe(before) // nimic cât e ascuns
    expect(s.opened).toHaveLength(1) // nici reîncercări
    s.setHidden(false)
    expect(s.refresh.mock.calls.length).toBe(before + 1)
    expect(s.opened).toHaveLength(2)
    expect(s.transport()).toBe('connecting')
    s.stop()
  })

  it('pornit cu tab-ul ascuns: nu deschide nimic până devine vizibil', () => {
    const s = start({ hidden: true })
    expect(s.opened).toHaveLength(0)
    expect(s.refresh).not.toHaveBeenCalled()
    s.setHidden(false)
    expect(s.opened).toHaveLength(1)
    s.stop()
  })

  it('stop(): închide canalul (removeChannel), oprește timerele și listener-ele', () => {
    const s = start()
    s.last().status('CHANNEL_ERROR')
    s.stop()
    expect(s.opened.every((c) => c.closed)).toBe(true)
    expect(s.transport()).toBe('closed')
    expect(s.listeners()).toBe(0)
    const before = s.refresh.mock.calls.length
    vi.advanceTimersByTime(120_000)
    expect(s.refresh.mock.calls.length).toBe(before)
    expect(s.opened).toHaveLength(1)
  })
})

describe('filtre și driverul mock', () => {
  it('matches: tabel, eveniment și coloana=eq.valoare', () => {
    const t: LiveTopic = { table: 'battles', event: '*', filter: 'team_b=eq.x' }
    expect(matches(t, { table: 'battles', event: 'INSERT', row: { team_b: 'x' } })).toBe(true)
    expect(matches(t, { table: 'battles', event: 'UPDATE', row: { team_b: 'x' } })).toBe(true)
    expect(matches(t, { table: 'battles', event: 'INSERT', row: { team_b: 'y' } })).toBe(false)
    expect(matches(t, { table: 'teams', event: 'INSERT', row: { team_b: 'x' } })).toBe(false)
    expect(matches({ table: 'teams', event: 'UPDATE' }, { table: 'teams', event: 'INSERT', row: {} })).toBe(false)
  })

  it('mockDriver: SUBSCRIBED, apoi doar evenimentele care se potrivesc; nimic după close', async () => {
    const got: LiveChange[] = []
    const status: ChannelStatus[] = []
    const ch = mockDriver.open('m', [{ table: 'teams', event: 'UPDATE', filter: 'id=eq.a' }], (c) => got.push(c), (s) => status.push(s))
    vi.advanceTimersByTime(50)
    expect(status).toEqual(['SUBSCRIBED'])
    emitMockChange('teams', 'UPDATE', { id: 'a' })
    emitMockChange('teams', 'UPDATE', { id: 'b' }) // altă echipă
    emitMockChange('team_members', 'INSERT', { team_id: 'a' }) // alt tabel
    await Promise.resolve()
    expect(got).toHaveLength(1)
    ch.close()
    emitMockChange('teams', 'UPDATE', { id: 'a' })
    await Promise.resolve()
    expect(got).toHaveLength(1)
  })
})
