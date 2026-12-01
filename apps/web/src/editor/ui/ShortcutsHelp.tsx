import { TOOL_INFO } from '../tools';

const OTHER: [string, string][] = [
  ['[ / ]', 'Taille −/+'],
  ['1 … 9, 0', 'Pression 10 % … 90 %, 100 %'],
  ['Maj (en traçant)', 'Ligne droite'],
  ['Alt (maintenu)', 'Pipette'],
  ['Espace + glisser', 'Déplacer la vue'],
  ['Molette / pincement', 'Zoom'],
  ['Ctrl/Cmd + 0', 'Ajuster la vue'],
  ['Ctrl/Cmd + Z', 'Annuler'],
  ['Ctrl/Cmd + Maj + Z', 'Rétablir'],
  ['Tab', 'Masquer l’interface'],
  ['?', 'Cette aide'],
];

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Raccourcis clavier"
      className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl border border-concrete-700 bg-concrete-950 p-6"
        onClick={(event) => {
          event.stopPropagation();
        }}
        role="document"
      >
        <h2 className="mb-4 font-tag text-2xl text-neon-cyan">Raccourcis</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          {Object.values(TOOL_INFO).map((info) => (
            <div key={info.key} className="contents">
              <dt>
                <kbd className="rounded bg-concrete-800 px-1.5 py-0.5 font-mono text-xs">
                  {info.key}
                </kbd>
              </dt>
              <dd>{info.label}</dd>
            </div>
          ))}
          {OTHER.map(([keys, action]) => (
            <div key={keys} className="contents">
              <dt>
                <kbd className="rounded bg-concrete-800 px-1.5 py-0.5 font-mono text-xs">
                  {keys}
                </kbd>
              </dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 rounded-lg border border-concrete-700 px-4 py-2 hover:border-neon-cyan"
        >
          Fermer
        </button>
      </div>
    </div>
  );
}
