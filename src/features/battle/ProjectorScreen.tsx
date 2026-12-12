// Ecranul de proiector (RT-07): pe un ecran mare, în landscape, fără login și fără bara de jos.
//
// /projector?festival=nibiru&group=18_plus  (group implicit 18_plus, festival implicit nibiru)
//            &url=https://...               (opțional: ce URL arată QR-ul; implicit adresa curentă)
//
// Arată clasamentul live al grupei (animat când se schimbă ordinea), battle-urile pe echipe în
// desfășurare cu scorul lor și un QR mare spre aplicație. Proiectorul n-are profil, deci RLS-ul nu-i
// arată nimic: citește prin api.getPublicLeaderboard / getPublicLiveBattles (funcții security definer
// care întorc doar nume, culoare și scor). Realtime nu trece de RLS pentru anon, deci polling la 1 s.

import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../services/api'
import type { AgeGroup, Festival, FestivalId, LeaderboardEntry, LiveBattleSummary } from '../../types'
import festivals from '../user/data/festivals.json'
import { GAME_LABELS, battleGame } from './constants'
import { LeaderboardList } from './Leaderboard'

const POLL_MS = 1000
const GROUPS: Record<AgeGroup, string> = { '14_15': '14–15 ani', '16_17': '16–17 ani', '18_plus': '18+' }

function useProjectorData(festival: FestivalId, group: AgeGroup) {
  const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null)
  const [battles, setBattles] = useState<LiveBattleSummary[]>([])
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    let alive = true
    let inflight = false
    const tick = async () => {
      if (inflight || document.hidden) return
      inflight = true
      try {
        const [lb, live] = await Promise.all([
          api.getPublicLeaderboard(festival, group),
          api.getPublicLiveBattles(festival, group),
        ])
        if (!alive) return
        setEntries(lb)
        setBattles(live)
        setOffline(false)
      } catch {
        if (alive) setOffline(true)
      } finally {
        inflight = false
      }
    }
    void tick()
    const t = setInterval(tick, POLL_MS)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [festival, group])

  return { entries, battles, offline }
}

function useQr(url: string) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(url, { margin: 1, width: 720, errorCorrectionLevel: 'M', color: { dark: '#12110f', light: '#ffffff' } })
      .then((d) => alive && setSrc(d))
      .catch(() => alive && setSrc(null))
    return () => {
      alive = false
    }
  }, [url])
  return src
}

export function ProjectorScreen() {
  const [params] = useSearchParams()
  const list = festivals as Festival[]
  const festival = list.find((f) => f.id === params.get('festival')) ?? list.find((f) => f.id === 'nibiru') ?? list[0]
  const groupParam = params.get('group') as AgeGroup | null
  const group: AgeGroup = groupParam && groupParam in GROUPS ? groupParam : '18_plus'
  const appUrl = params.get('url') || `${window.location.origin}/`

  const { entries, battles, offline } = useProjectorData(festival.id, group)
  const qr = useQr(appUrl)

  useEffect(() => {
    document.title = `QueueUp · Clasament ${festival.name}`
  }, [festival.name])

  return (
    <div className="grid h-[100dvh] w-full grid-cols-[1.5fr_1fr] gap-[3vw] overflow-hidden bg-bg p-[3vw] text-fg">
      <section aria-label="Clasament live" className="flex min-h-0 flex-col">
        <header className="mb-[2.5vh] flex items-end justify-between gap-6">
          <div>
            <div className="flex items-center gap-3 text-[1.3vw] font-medium uppercase tracking-[0.2em] text-muted">
              <span className="live-dot" aria-hidden="true" />
              {offline ? 'Reconectare…' : 'Live'}
            </div>
            <h1 className="display mt-2 text-[4.2vw] font-bold leading-none">Clasament</h1>
          </div>
          <p className="text-right text-[1.6vw] leading-tight text-muted">
            <span className="display block font-semibold text-fg">{festival.name}</span>
            {GROUPS[group]}
          </p>
        </header>
        <div className="min-h-0 flex-1">
          {entries === null ? (
            <p className="text-[1.8vw] text-muted">Se încarcă…</p>
          ) : entries.length === 0 ? (
            <p className="text-[1.8vw] text-muted">Încă nu e nicio echipă. Scanează QR-ul și intră în coadă.</p>
          ) : (
            <LeaderboardList entries={entries.slice(0, 10)} size="xl" />
          )}
        </div>
      </section>

      <aside className="flex min-h-0 flex-col gap-[3vh]">
        <div className="flex flex-col items-center gap-[1.5vh] rounded-[2vw] bg-surface p-[2vw] text-center">
          {qr ? (
            <img src={qr} alt={`Cod QR spre ${appUrl}`} className="aspect-square w-[22vw] max-w-full rounded-[1vw] bg-white" />
          ) : (
            <div className="aspect-square w-[22vw] rounded-[1vw] bg-surface-2" aria-hidden />
          )}
          <p className="display text-[2vw] font-bold leading-tight">Scanează și intră în joc</p>
          <p className="break-all text-[1.1vw] text-muted">{appUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}</p>
        </div>

        <section aria-label="Battle-uri acum" className="min-h-0 flex-1">
          <h2 className="mb-[1.2vh] text-[1.5vw] font-semibold uppercase tracking-[0.15em] text-muted">Battle-uri acum</h2>
          {battles.length === 0 ? (
            <p className="text-[1.4vw] text-muted">Niciun battle în desfășurare.</p>
          ) : (
            <ul className="flex flex-col gap-[1vh]">
              {battles.slice(0, 4).map((b) => (
                <li key={b.id} className="rounded-[1.2vw] bg-surface px-[1.3vw] py-[1.2vh]">
                  <div className="flex items-center justify-between text-[1vw] text-muted">
                    <span>
                      Runda {Math.min(b.current_q + 1, b.total_q)} din {b.total_q}
                    </span>
                    {/* doar jocul: proiectorul nu arată niciodată întrebarea sau poza */}
                    <span className="rounded-full bg-surface-2 px-[0.7vw] py-[0.2vh] font-semibold uppercase tracking-wider">
                      {GAME_LABELS[battleGame(b)]}
                    </span>
                  </div>
                  {[b.a, b.b].map((side) => (
                    <div key={side.team_id} className="mt-[0.6vh] flex items-center gap-[0.8vw]">
                      <span className="h-[1.3vw] w-[1.3vw] shrink-0 rounded-full" style={{ background: side.color }} aria-hidden />
                      <span className="display min-w-0 flex-1 truncate text-[1.5vw] font-semibold">{side.name}</span>
                      <span className="display text-[1.8vw] font-bold tabular-nums">{side.score}</span>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  )
}
