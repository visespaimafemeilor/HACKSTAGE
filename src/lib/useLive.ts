// useLive: o resursă citită prin `api` și ținută la zi de live() (canal realtime sau polling).
// La fiecare semnal re-citește; mai multe semnale în rafală (ex. 5 membri inserați de match_user)
// produc o singură citire în plus, iar un răspuns vechi nu îl suprascrie pe unul mai nou.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { live, type LiveTopic, type Transport } from './realtime'

export interface LiveResource<T> {
  data: T
  /** pentru actualizări optimiste sau rezultatul unei acțiuni (ex. nextQuestion) */
  setData: (next: T | ((prev: T) => T)) => void
  loading: boolean
  error: unknown
  transport: Transport
  refresh: () => void
}

/**
 * @param key   identitatea abonamentului; când se schimbă, canalul se reface. null = oprit.
 * @param topics tabelele și filtrele ascultate (doar insert / update)
 * @param fetcher re-citirea prin api
 * @param initial valoarea până la prima citire (și când key e null)
 * @param merge   opțional: cum se combină o citire nouă cu ce e deja (ex. păstrează battle-ul mai avansat)
 */
export function useLive<T>(
  key: string | null,
  topics: LiveTopic[],
  fetcher: () => Promise<T>,
  initial: T,
  merge?: (prev: T, next: T) => T,
): LiveResource<T> {
  const [data, setData] = useState<T>(initial)
  const [loading, setLoading] = useState(key !== null)
  const [error, setError] = useState<unknown>(null)
  const [transport, setTransport] = useState<Transport>('closed')
  const fetcherRef = useRef(fetcher)
  const mergeRef = useRef(merge)
  useLayoutEffect(() => {
    fetcherRef.current = fetcher
    mergeRef.current = merge
  })
  const refreshRef = useRef<() => void>(() => {})
  const initialRef = useRef(initial)
  const loadedRef = useRef(false)
  const topicsKey = JSON.stringify(topics)

  useEffect(() => {
    if (key === null) {
      setData(initialRef.current)
      loadedRef.current = false
      setLoading(false)
      setTransport('closed')
      return
    }
    if (!loadedRef.current) setLoading(true)
    let alive = true
    let inflight = false
    let dirty = false

    const run = async () => {
      if (!alive) return
      if (inflight) {
        dirty = true
        return
      }
      inflight = true
      try {
        const next = await fetcherRef.current()
        if (alive) {
          setData((prev) => (mergeRef.current ? mergeRef.current(prev, next) : next))
          setError(null)
        }
      } catch (e) {
        if (alive) setError(e)
      } finally {
        inflight = false
        if (alive) {
          loadedRef.current = true
          setLoading(false)
        }
        if (alive && dirty) {
          dirty = false
          void run()
        }
      }
    }
    refreshRef.current = () => void run()

    const stop = live({
      name: key,
      topics: JSON.parse(topicsKey) as LiveTopic[],
      refresh: () => void run(),
      onTransport: (t) => alive && setTransport(t),
    })
    return () => {
      alive = false
      refreshRef.current = () => {}
      stop()
    }
  }, [key, topicsKey])

  const refresh = useCallback(() => refreshRef.current(), [])
  return { data, setData, loading, error, transport, refresh }
}
