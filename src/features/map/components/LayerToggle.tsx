export type Layers = { queues: boolean; density: boolean; teams: boolean; players: boolean; pois: boolean };

const LABELS: [keyof Layers, string][] = [['queues', 'Contur cozi'], ['density', 'Aglomerare'], ['teams', 'Echipe'], ['players', 'Jucători'], ['pois', 'Puncte de interes']];
/** Straturile cu persoane (echipe, jucători solo) nu apar pentru 14–15. */
const PEOPLE: (keyof Layers)[] = ['teams', 'players'];

export default function LayerToggle({ layers, onChange, teamsAllowed }: { layers: Layers; onChange: (l: Layers) => void; teamsAllowed: boolean }) {
  return (
    <div role="group" aria-label="Straturi pe hartă" className="flex gap-1.5 overflow-x-auto px-3 pb-1">
      {LABELS.filter(([k]) => !PEOPLE.includes(k) || teamsAllowed).map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange({ ...layers, [k]: !layers[k] })} aria-pressed={layers[k]}
          className={`min-h-10 shrink-0 rounded-full border px-3.5 text-sm font-medium ${layers[k] ? 'border-accent bg-accent text-on-accent' : 'border-surface bg-surface text-muted hover:text-fg'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
