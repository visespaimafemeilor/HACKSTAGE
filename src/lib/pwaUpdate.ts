// Actualizarea aplicației instalate (PWA).
//
// Service worker-ul nou intră singur imediat ce e descărcat (registerType „autoUpdate” în vite.config.ts),
// deci și telefoanele cu o versiune veche a aplicației îl primesc. Pagina deschisă rulează însă tot codul
// vechi până la o reîncărcare; pe aceea o alegem noi:
//   - verificăm dacă e o versiune nouă la pornire, la fiecare minut și când aplicația revine în față;
//   - când e una, reîncărcăm imediat, cu excepția ecranelor unde o reîncărcare ar strica ceva: un battle
//     în desfășurare sau onboarding-ul pe jumătate completat. Acolo așteptăm până pleci de pe ecran sau
//     până aplicația trece în fundal.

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
  registerSW({
    immediate: true,
    // service worker-ul nou a intrat; fără acest callback, biblioteca ar reîncărca pagina pe loc
    onNeedReload() {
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
      location.reload()
    }
  }

  document.addEventListener('visibilitychange', applyWhenIdle)
  // navigarea în aplicație (pushState) nu are eveniment: verificăm des, e doar o comparație de string-uri
  setInterval(applyWhenIdle, IDLE_CHECK_MS)
}
