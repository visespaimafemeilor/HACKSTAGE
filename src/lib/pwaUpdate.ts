// Actualizarea aplicației instalate (PWA). Fără asta, telefonul arată versiunea veche până la a doua
// redeschidere: service worker-ul nou se descarcă în fundal, dar pagina rămâne pe cel vechi.
//
// Acum: verificăm dacă e o versiune nouă la pornire, la fiecare minut și când aplicația revine în față.
// Când e una, o aplicăm (reîncărcare) imediat, cu excepția ecranelor unde o reîncărcare ar strica ceva:
// un battle în desfășurare sau onboarding-ul pe jumătate completat. Acolo așteptăm până pleci de pe
// ecran sau până aplicația trece în fundal.

import { registerSW } from 'virtual:pwa-register'

const CHECK_MS = 60_000
const IDLE_CHECK_MS = 3_000
const BUSY_PATHS = ['/battle', '/onboarding']

/** Pe ecranul ăsta o reîncărcare ar întrerupe ceva (battle, onboarding)? */
export function isBusyPath(path: string): boolean {
  return BUSY_PATHS.some((p) => path === p || path.startsWith(`${p}/`))
}

export function startPwaUpdates() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return

  let waiting = false
  const applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      applyWhenIdle()
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => {
        if (navigator.onLine) void registration.update().catch(() => {})
      }
      setInterval(check, CHECK_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })

  function applyWhenIdle() {
    if (!waiting) return
    if (document.visibilityState === 'hidden' || !isBusyPath(location.pathname)) {
      waiting = false
      void applyUpdate(true)
    }
  }

  document.addEventListener('visibilitychange', applyWhenIdle)
  // navigarea în aplicație (pushState) nu are eveniment: verificăm des, e doar o comparație de string-uri
  setInterval(applyWhenIdle, IDLE_CHECK_MS)
}
