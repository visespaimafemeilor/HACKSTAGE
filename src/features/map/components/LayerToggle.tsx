export type Layers = { queues: boolean; density: boolean; teams: boolean; players: boolean; pois: boolean };

const LABELS: [keyof Layers, string][] = [['queues', 'Cozi'], ['density', 'Aglomerare'], ['teams', 'Echipe'], ['players', 'Jucători'], ['pois', 'POI']];
/** Straturile cu persoane (echipe, jucători solo) nu apar pentru 14–15. */
const PEOPLE: (keyof Layers)[] = ['teams', 'players'];

export default function LayerToggle({ layers, onChange, teamsAllowed }: { layers: Layers; onChange: (l: Layers) => void; teamsAllowed: boolean }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto px-3 pb-1">
      {LABELS.filter(([k]) => !PEOPLE.includes(k) || teamsAllowed).map(([k, label]) => (
        <button key={k} onClick={() => onChange({ ...layers, [k]: !layers[k] })} aria-pressed={layers[k]}
          className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold shadow backdrop-blur ${layers[k] ? 'border-accent bg-accent text-white' : 'border-line bg-surface/90 text-muted'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
