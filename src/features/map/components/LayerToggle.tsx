export type Layers = { queues: boolean; density: boolean; teams: boolean; pois: boolean };

const LABELS: [keyof Layers, string][] = [['queues', 'Cozi'], ['density', 'Aglomerare'], ['teams', 'Echipe'], ['pois', 'POI']];

export default function LayerToggle({ layers, onChange, teamsAllowed }: { layers: Layers; onChange: (l: Layers) => void; teamsAllowed: boolean }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto px-3 pb-1">
      {LABELS.filter(([k]) => k !== 'teams' || teamsAllowed).map(([k, label]) => (
        <button key={k} onClick={() => onChange({ ...layers, [k]: !layers[k] })} aria-pressed={layers[k]}
          className={`h-11 shrink-0 rounded-full px-4 text-sm font-semibold shadow ${layers[k] ? 'bg-brand-purple text-white' : 'bg-white/90 text-gray-700'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
