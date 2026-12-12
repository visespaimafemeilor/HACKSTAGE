import { useState } from 'react'
import { LEVEL_COLOR, LEVEL_LABEL } from '../map/layers/QueueLayer'
import type { TonightConcert, TonightCrowd } from '../../types'
import { arriveBy, peopleCount, percentText } from './crowd'
import TonightVote from './TonightVote'

type Props = {
  crowd: TonightCrowd | null
  loading: boolean
  failed: boolean
  onVoted: (crowd: TonightCrowd) => void
  onShowStage: (c: TonightConcert) => void
}

/**
 * Foaia „Scene” (butonul din header, lângă „Cozi”): sondajul „Pe cine vrei să vezi diseară?” și lista concertelor
 * de azi, cu aglomerarea, „~X oameni · Y%” și când să ajungi. Tap pe un concert → scena pe hartă.
 */
export default function TonightSection({ crowd, loading, failed, onVoted, onShowStage }: Props) {
  const [editing, setEditing] = useState(false)

  return (
    <section aria-labelledby="tonight-title">
      <h2 id="tonight-title" className="page-title">Diseară la scene</h2>

      {!crowd ? (
        <p role="status" className="mt-3 text-sm text-muted">
          {failed ? 'Nu am putut încărca programul de azi. Reîncercăm în curând.' : loading ? 'Se încarcă programul de azi…' : 'Festivalul tău nu are încă programul în aplicație.'}
        </p>
      ) : (
        <>
          {!crowd.voted || editing ? (
            <div className="mt-3 rounded-3xl bg-surface-2 p-4">
              <h3 className="text-lg font-semibold leading-tight">Pe cine vrei să vezi diseară?</h3>
              <div className="mt-1">
                <TonightVote
                  key={crowd.voted ? 'edit' : 'new'}
                  crowd={crowd}
                  onVoted={(res) => { setEditing(false); onVoted(res); }}
                  onCancel={editing ? () => setEditing(false) : undefined}
                  cancelLabel="Renunță"
                />
              </div>
            </div>
          ) : (
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-sm text-muted">Ai votat azi. Concertele tale sunt marcate.</p>
              <button type="button" onClick={() => setEditing(true)} className="min-h-11 shrink-0 rounded-full bg-surface-2 px-4 text-sm font-semibold hover:bg-line">
                Schimbă alegerea
              </button>
            </div>
          )}

          <p className="mt-4 text-sm text-muted">Alege un concert ca să vezi scena pe hartă.</p>
          <ul className="mt-1 divide-y divide-line">
            {crowd.concerts.map((c) => (
              <li key={c.artist_id}>
                <button type="button" onClick={() => onShowStage(c)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left hover:text-accent-ink">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: LEVEL_COLOR[c.level] }} aria-hidden />
                  <span className="w-11 shrink-0 text-sm font-semibold tabular-nums">{c.starts_at}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {c.artist_name}
                      {c.mine && <span className="ml-1.5 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent" title="ales de tine">ales</span>}
                    </span>
                    <span className="block truncate text-xs text-muted">{c.stage_name} · {LEVEL_LABEL[c.level]}</span>
                  </span>
                  <span className="shrink-0 text-right text-sm tabular-nums">
                    <span className="block">{c.estimated_people != null ? `${peopleCount(c.estimated_people)} oameni · ${percentText(c.share)}` : percentText(c.share)}</span>
                    <span className="block text-xs text-muted">{c.arrive_early_min > 0 ? `vino pe la ${arriveBy(c.starts_at, c.arrive_early_min)}` : 'vino la fix'}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!crowd.enough && <p className="mt-2 text-xs text-muted">Încă puține răspunsuri azi, așa că arătăm doar procente.</p>}
        </>
      )}
    </section>
  )
}
