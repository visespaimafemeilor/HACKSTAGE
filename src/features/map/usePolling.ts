import { useCallback, useEffect, useRef, useState } from 'react';

/** Polling la `ms`, pus pe pauză când tab-ul e ascuns; reia imediat când revine vizibil. */
export function usePolling<T>(fetcher: () => Promise<T>, ms: number, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const ref = useRef(fetcher);
  ref.current = fetcher;

  const refresh = useCallback(async () => {
    try { setData(await ref.current()); setError(null); } catch (e) { setError(e); }
  }, []);

  useEffect(() => {
    if (!enabled) { setData(null); return; }
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (!timer) { refresh(); timer = setInterval(refresh, ms); } };
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
    const onVis = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVis);
    return () => { stop(); document.removeEventListener('visibilitychange', onVis); };
  }, [ms, enabled, refresh]);

  return { data, error, refresh };
}
