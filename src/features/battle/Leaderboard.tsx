// Clasamentul (RT-07): lista animată (aceeași în aplicație și pe proiector) și secțiunea din ecranul Battle.

import { useLayoutEffect, useRef } from 'react'
import { ErrorState, Skeleton } from '../../components/ui'
import type { FestivalId, LeaderboardEntry } from '../../types'
import { useLeaderboard } from './liveBattle'

const TOP = 10

/**
 * Lista de echipe după scor. Când se schimbă ordinea, rândurile alunecă la locul nou (FLIP), iar un
 * scor care crește clipește scurt. Cu prefers-reduced-motion: fără animații.
 */
export function LeaderboardList({
  entries,
  highlightId,
  size = 'md',
  startRank = 1,
}: {
  entries: LeaderboardEntry[]
  highlightId?: string | null
  size?: 'md' | 'xl'
  startRank?: number
}) {
  const rows = useRef(new Map<string, HTMLLIElement>())
  const prev = useRef(new Map<string, { top: number; score: number }>())
  const signature = entries.map((e) => `${e.team_id}:${e.score}`).join('|')

  useLayoutEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const next = new Map<string, { top: number; score: number }>()
    for (const e of entries) {
      const el = rows.current.get(e.team_id)
      if (!el) continue
      const top = el.offsetTop
      next.set(e.team_id, { top, score: e.score })
      const before = prev.current.get(e.team_id)
      if (!before || reduce || !el.animate) continue
      if (before.top !== top) {
        el.animate([{ transform: `translateY(${before.top - top}px)` }, { transform: 'translateY(0)' }], {
          duration: 700,
          easing: 'cubic-bezier(.2,.8,.2,1)',
        })
      }
      if (e.score > before.score) {
        el.animate(
          [
            { boxShadow: '0 0 0 3px var(--color-accent)' },
            { boxShadow: '0 0 0 0 transparent' },
          ],
          { duration: 1400, easing: 'ease-out' },
        )
      }
    }
    prev.current = next
    // signature acoperă ordinea și scorurile
  }, [signature]) // eslint-disable-line react-hooks/exhaustive-deps

  const xl = size === 'xl'
  return (
    <ol className={`flex flex-col ${xl ? 'gap-[1.1vh]' : 'gap-2'}`}>
      {entries.map((e, i) => {
        const mine = e.team_id === highlightId
        return (
          <li
            key={e.team_id}
            ref={(el) => {
              if (el) rows.current.set(e.team_id, el)
              else rows.current.delete(e.team_id)
            }}
            aria-current={mine || undefined}
            className={`relative flex items-center rounded-2xl ${
              xl ? 'gap-[1.4vw] px-[1.4vw] py-[1.3vh]' : 'min-h-14 gap-3 px-4 py-2'
            } ${mine ? 'bg-accent text-on-accent' : 'bg-surface'}`}
          >
            <span
              className={`shrink-0 text-right font-mono font-semibold tabular-nums ${xl ? 'w-[3vw] text-[2vw]' : 'w-6 text-sm'} ${mine ? '' : 'text-muted'}`}
            >
              {startRank + i}
            </span>
            <span
              className={`shrink-0 rounded-full ${xl ? 'h-[2.2vw] w-[2.2vw]' : 'h-6 w-6'} ${mine ? 'ring-2 ring-on-accent/70' : ''}`}
              style={{ background: e.color }}
              aria-hidden
            />
            <span className={`display min-w-0 flex-1 truncate font-semibold ${xl ? 'text-[2.3vw]' : ''}`}>
              {e.name}
              {mine && <span className="sr-only"> (echipa ta)</span>}
            </span>
            <span className={`display shrink-0 font-bold tabular-nums ${xl ? 'text-[2.6vw]' : 'text-lg'}`}>{e.score}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** Secțiunea din ecranul Battle: echipele din festivalul și grupa ta, live, cu echipa ta evidențiată. */
export function Leaderboard({ festival, myTeamId }: { festival: FestivalId; myTeamId: string | null }) {
  const { entries, loading, error } = useLeaderboard(festival)
  const top = entries.slice(0, TOP)
  const myRank = myTeamId ? entries.findIndex((e) => e.team_id === myTeamId) : -1

  return (
    <section aria-label="Clasament" className="border-t border-line pt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold">Clasament</h2>
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
          <span className="live-dot" aria-hidden="true" />
          live
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">Echipele din grupa ta, după punctele din battle-uri.</p>
      <div className="mt-4">
        {loading && entries.length === 0 ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Se încarcă clasamentul</span>
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : error && entries.length === 0 ? (
          <ErrorState title="Nu am putut încărca clasamentul." detail="Verifică conexiunea; reîncercăm automat." />
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted">Încă nu e nicio echipă în grupa ta.</p>
        ) : (
          <>
            <LeaderboardList entries={top} highlightId={myTeamId} />
            {myRank >= TOP && (
              <div className="mt-2 border-t border-dashed border-line pt-2">
                <LeaderboardList entries={[entries[myRank]]} highlightId={myTeamId} startRank={myRank + 1} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
