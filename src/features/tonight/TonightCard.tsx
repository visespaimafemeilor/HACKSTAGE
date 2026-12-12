import { Icon } from '../../components/icons'
import type { TonightConcert, TonightCrowd } from '../../types'
import { concertSummary } from './crowd'
import TonightVote from './TonightVote'

type Props = {
  crowd: TonightCrowd
  /** rezultatele votului de acum; cât e null, cardul arată alegerea */
  result: TonightCrowd | null
  /** după vot: rezultatele (cardul le arată imediat) */
  onVoted: (crowd: TonightCrowd) => void
  /** „Sari” sau închiderea rezultatelor */
  onClose: () => void
  onShowStage: (c: TonightConcert) => void
  onShowAll: () => void
}

/**
 * Cardul mic de pe hartă (nu modal): alegi 1–3 artiști care cântă azi sau „Sari”. După vot îți arată imediat cât
 * de plin va fi la concertele alese. Apare o dată pe zi, cât stai la coadă (vezi MapScreen).
 * Același vot și aceeași listă sunt oricând în foaia „Scene” (butonul din header).
 */
export default function TonightCard({ crowd, result, onVoted, onClose, onShowStage, onShowAll }: Props) {
  const chosen = result?.concerts.filter((c) => c.mine) ?? []

  return (
    <section aria-label="Pe cine vrei să vezi diseară?" className="mx-auto w-full max-w-md rounded-3xl bg-surface p-4 shadow-[0_1px_3px_rgba(0,0,0,.25)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="eyebrow">Diseară</p>
          <h2 className="text-lg font-semibold leading-tight">{result ? 'Unde va fi lume' : 'Pe cine vrei să vezi diseară?'}</h2>
        </div>
        {result && (
          <button type="button" aria-label="Închide" onClick={onClose} className="-mr-2 -mt-1 grid min-h-11 min-w-11 place-items-center rounded-full text-muted hover:text-fg">
            <Icon name="close" className="h-5 w-5" />
          </button>
        )}
      </div>

      {!result ? (
        <div className="mt-1"><TonightVote crowd={crowd} onVoted={onVoted} onCancel={onClose} compact /></div>
      ) : (
        <>
          <ul className="mt-2 space-y-2" role="status">
            {chosen.map((c) => (
              <li key={c.artist_id}>
                <button type="button" onClick={() => onShowStage(c)} className="w-full rounded-2xl bg-surface-2 px-3.5 py-2.5 text-left text-sm hover:bg-line">
                  <span className="font-semibold">{c.artist_name} · {c.stage_name} · {c.starts_at}</span>
                  <span className="text-muted"> — {concertSummary(c)}</span>
                </button>
              </li>
            ))}
          </ul>
          {!result.enough && (
            <p className="mt-2 text-xs text-muted">Încă puține răspunsuri azi, așa că arătăm doar procente.</p>
          )}
          <button type="button" onClick={onShowAll} className="mt-2 min-h-11 text-sm font-semibold text-accent-ink hover:underline">
            Vezi toate scenele
          </button>
        </>
      )}
    </section>
  )
}
