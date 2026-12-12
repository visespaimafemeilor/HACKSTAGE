// Realtime (RT-06): livrarea schimbărilor din teams, team_members și battles către ecrane.
//
// Un singur mecanism, două surse („drivere”):
//   * Supabase: Postgres Changes pe un canal. Serverul trece fiecare eveniment prin RLS-ul abonatului,
//     deci nimeni nu primește evenimente din altă grupă sau din altă echipă;
//   * mock (VITE_USE_MOCKS=true): un emitter local, apelat de api.mock.*, cu aceleași tabele și filtre.
//
// Reguli (vezi supabase/migrations/20261212180000_realtime.sql):
//   * doar INSERT și UPDATE. Pe DELETE, Supabase nu aplică nici RLS, nici filtrele, așa că nu ne abonăm
//     niciodată (ieșirile din echipă vin ca UPDATE pe teams, prin triggerul de pe team_members);
//   * evenimentul e doar un semnal: hook-ul re-citește prin `api`, deci forma datelor e cea din types.ts.
//
// Rezervă: dacă un canal nu ajunge la SUBSCRIBED în 5 s sau dă CHANNEL_ERROR / TIMED_OUT / CLOSED,
// trecem pe polling la 2 s și reîncercăm conexiunea în fundal (5 s, 10 s, 20 s, apoi la 30 s). Când
// canalul revine, polling-ul se oprește și facem o re-citire (ce s-a pierdut între timp).
// Cu tab-ul ascuns: canalul se închide, polling-ul se oprește; la revenire: re-citire + reconectare.

import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type LiveTable = 'teams' | 'team_members' | 'battles' | 'team_messages' | 'direct_messages'
/** '*' = INSERT + UPDATE (niciodată DELETE) */
export type LiveEvent = 'INSERT' | 'UPDATE' | '*'

export interface LiveTopic {
  table: LiveTable
  event: LiveEvent
  /** filtru Postgres Changes, doar forma `coloana=eq.valoare` */
  filter?: string
}

/** Cum ajung datele acum. Doar informativ (teste, debug): UI-ul arată la fel în toate stările. */
export type Transport = 'connecting' | 'live' | 'polling' | 'paused' | 'closed'

export type ChannelStatus = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED'

export interface LiveChange {
  table: LiveTable
  event: 'INSERT' | 'UPDATE'
  row: Record<string, unknown>
}

export interface LiveChannel {
  close(): void
}

/** Sursa evenimentelor. open() întoarce imediat; statusul vine prin onStatus. */
export interface LiveDriver {
  open(
    name: string,
    topics: LiveTopic[],
    onChange: (change: LiveChange) => void,
    onStatus: (status: ChannelStatus) => void,
  ): LiveChannel
}

const events = (e: LiveEvent): ('INSERT' | 'UPDATE')[] => (e === '*' ? ['INSERT', 'UPDATE'] : [e])

/** `coloana=eq.valoare` -> [coloana, valoare]; orice altă formă e o greșeală de programare. */
export function parseFilter(filter: string): [string, string] {
  const m = /^([a-z_]+)=eq\.(.+)$/.exec(filter)
  if (!m) throw new Error(`Filtru realtime nesuportat: ${filter} (doar coloana=eq.valoare)`)
  return [m[1], m[2]]
}

export function matches(topic: LiveTopic, change: LiveChange): boolean {
  if (topic.table !== change.table || !events(topic.event).includes(change.event)) return false
  if (!topic.filter) return true
  const [col, value] = parseFilter(topic.filter)
  return String(change.row[col]) === value
}

// ── driver Supabase ──────────────────────────────────────────────────────

export const supabaseDriver: LiveDriver = {
  open(name, topics, onChange, onStatus) {
    const sb = supabase()
    let channel: RealtimeChannel = sb.channel(name)
    for (const topic of topics) {
      if (topic.filter) parseFilter(topic.filter)
      for (const event of events(topic.event)) {
        channel = channel.on(
          'postgres_changes',
          { event, schema: 'public', table: topic.table, ...(topic.filter ? { filter: topic.filter } : {}) },
          (payload) => onChange({ table: topic.table, event, row: (payload.new ?? {}) as Record<string, unknown> }),
        )
      }
    }
    let closed = false
    channel.subscribe((status) => {
      if (!closed) onStatus(status as ChannelStatus)
    })
    return {
      close() {
        closed = true
        void sb.removeChannel(channel)
      },
    }
  },
}

// ── driver mock: emitter local ───────────────────────────────────────────

type BusListener = (change: LiveChange) => void
const bus = new Set<BusListener>()

/** Apelat de api.mock.* după fiecare scriere, ca un trigger de Postgres Changes. */
export function emitMockChange(table: LiveTable, event: 'INSERT' | 'UPDATE', row: Record<string, unknown>) {
  const change: LiveChange = { table, event, row }
  // asincron, ca la un eveniment de rețea: scrierea se termină înainte să reacționeze ecranele
  queueMicrotask(() => {
    for (const l of [...bus]) l(change)
  })
}

export const mockDriver: LiveDriver = {
  open(_name, topics, onChange, onStatus) {
    const listener: BusListener = (change) => {
      if (topics.some((t) => matches(t, change))) onChange(change)
    }
    bus.add(listener)
    let closed = false
    setTimeout(() => !closed && onStatus('SUBSCRIBED'), 30)
    return {
      close() {
        closed = true
        bus.delete(listener)
      },
    }
  },
}

// ── comutatoare pentru teste pe telefon ──────────────────────────────────
// localStorage['qu.realtime'] = 'off' -> fără canal, direct polling (ca un websocket blocat).

function forcedOff(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('qu.realtime') === 'off'
  } catch {
    return false
  }
}

const useMocks = import.meta.env?.VITE_USE_MOCKS !== 'false'
export const defaultDriver: LiveDriver = useMocks ? mockDriver : supabaseDriver

// ── live(): canal + rezervă pe polling ───────────────────────────────────

export const POLL_MS = 2000
export const SUBSCRIBE_TIMEOUT_MS = 5000
export const RETRY_MS = 5000
export const RETRY_MAX_MS = 30000

/** Ce are nevoie live() din browser; în teste se dă un fals. */
export interface LiveEnv {
  isHidden(): boolean
  onVisibilityChange(cb: () => void): () => void
  onOnline(cb: () => void): () => void
  forcedOff(): boolean
}

export const browserEnv: LiveEnv = {
  isHidden: () => typeof document !== 'undefined' && document.hidden,
  onVisibilityChange(cb) {
    if (typeof document === 'undefined') return () => {}
    document.addEventListener('visibilitychange', cb)
    return () => document.removeEventListener('visibilitychange', cb)
  },
  onOnline(cb) {
    if (typeof window === 'undefined') return () => {}
    window.addEventListener('online', cb)
    return () => window.removeEventListener('online', cb)
  },
  forcedOff,
}

export interface LiveOptions {
  /** nume unic al canalului (ex. `team:<id>`); i se adaugă un contor la fiecare reconectare */
  name: string
  topics: LiveTopic[]
  /** re-citirea: chemată la pornire, la fiecare eveniment, la fiecare pas de polling și la reconectare */
  refresh: () => void
  onTransport?: (t: Transport) => void
  driver?: LiveDriver
  env?: LiveEnv
  pollMs?: number
  subscribeTimeoutMs?: number
  retryMs?: number
  retryMaxMs?: number
}

let channelSeq = 0

/**
 * Doar în dev: starea fiecărui abonament, ca să se poată verifica din consolă pe ce cale vin datele
 * (`window.__quRealtime` -> { 'team:…': 'live', 'battle:…': 'polling' }).
 */
const debugRegistry: Record<string, Transport> = {}
if (import.meta.env?.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __quRealtime: Record<string, Transport> }).__quRealtime = debugRegistry
}

/** Pornește ascultarea. Întoarce funcția de oprire (removeChannel + toate timerele). */
export function live(o: LiveOptions): () => void {
  const driver = o.driver ?? defaultDriver
  const env = o.env ?? browserEnv
  const pollMs = o.pollMs ?? POLL_MS
  const subscribeTimeoutMs = o.subscribeTimeoutMs ?? SUBSCRIBE_TIMEOUT_MS
  const retryMs = o.retryMs ?? RETRY_MS
  const retryMaxMs = o.retryMaxMs ?? RETRY_MAX_MS

  let channel: LiveChannel | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let connectTimer: ReturnType<typeof setTimeout> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let attempt = 0
  let stopped = false
  let paused = false
  let transport: Transport | null = null

  const setTransport = (t: Transport) => {
    if (t === transport) return
    transport = t
    if (t === 'closed') delete debugRegistry[o.name]
    else debugRegistry[o.name] = t
    o.onTransport?.(t)
  }

  let lastRefresh = -Infinity
  const refresh = () => {
    lastRefresh = Date.now()
    o.refresh()
  }

  const startPolling = () => {
    if (!pollTimer) {
      // imediat, dacă n-am citit chiar acum (ex. pornire direct pe polling)
      if (Date.now() - lastRefresh >= pollMs / 2) refresh()
      pollTimer = setInterval(refresh, pollMs)
    }
    setTransport('polling')
  }
  const stopPolling = () => {
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = null
  }
  const clearTimer = (t: ReturnType<typeof setTimeout> | null) => {
    if (t) clearTimeout(t)
  }
  const closeChannel = () => {
    clearTimer(connectTimer)
    connectTimer = null
    const ch = channel
    channel = null
    ch?.close()
  }

  const scheduleRetry = () => {
    clearTimer(retryTimer)
    const wait = Math.min(retryMs * 2 ** attempt, retryMaxMs)
    attempt++
    retryTimer = setTimeout(connect, wait)
  }

  const fail = () => {
    if (stopped || paused) return
    closeChannel()
    startPolling()
    scheduleRetry()
  }

  function connect() {
    if (stopped || paused) return
    clearTimer(retryTimer)
    retryTimer = null
    closeChannel()
    if (env.forcedOff()) {
      startPolling()
      return
    }
    if (!pollTimer) setTransport('connecting')
    const ch: LiveChannel = driver.open(
      `${o.name}:${++channelSeq}`,
      o.topics,
      () => {
        if (channel === ch) refresh()
      },
      (status) => {
        if (channel !== ch) return // canal vechi, deja înlocuit
        if (status === 'SUBSCRIBED') {
          clearTimer(connectTimer)
          connectTimer = null
          attempt = 0
          stopPolling()
          setTransport('live')
          refresh() // ce s-a schimbat între prima citire (sau polling) și abonare
        } else {
          fail()
        }
      },
    )
    channel = ch
    connectTimer = setTimeout(fail, subscribeTimeoutMs)
  }

  const pause = () => {
    paused = true
    closeChannel()
    stopPolling()
    clearTimer(retryTimer)
    retryTimer = null
    setTransport('paused')
  }
  const resume = () => {
    paused = false
    attempt = 0
    refresh()
    connect()
  }

  const offVisibility = env.onVisibilityChange(() => {
    if (stopped) return
    if (env.isHidden()) pause()
    else if (paused) resume()
  })
  // rețeaua a revenit: nu mai aștepta următoarea reîncercare
  const offOnline = env.onOnline(() => {
    if (stopped || paused || transport !== 'polling') return
    attempt = 0
    connect()
  })

  if (env.isHidden()) {
    pause()
  } else {
    refresh()
    connect()
  }

  return () => {
    stopped = true
    offVisibility()
    offOnline()
    closeChannel()
    stopPolling()
    clearTimer(retryTimer)
    setTransport('closed')
  }
}
