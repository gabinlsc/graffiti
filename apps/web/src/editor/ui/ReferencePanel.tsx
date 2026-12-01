import { useEffect } from 'react';
import { useEditor } from '../store';
import { Section, Slider } from './fields';

/** Image de référence affichée par-dessus la toile. Elle reste dans le navigateur. */
export function ReferencePanel() {
  const reference = useEditor((s) => s.reference);
  const set = useEditor((s) => s.set);

  // L'URL locale est libérée quand l'image change ou que l'éditeur se ferme.
  useEffect(
    () => () => {
      if (reference !== null) URL.revokeObjectURL(reference.url);
    },
    [reference],
  );

  return (
    <Section title="Image de référence">
      <p className="text-xs text-concrete-400">
        Juste pour toi : elle n’est jamais envoyée au serveur ni publiée.
      </p>
      <input
        type="file"
        accept="image/*"
        aria-label="Choisir une image de référence"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined)
            set({ reference: { url: URL.createObjectURL(file), opacity: 0.4 } });
        }}
        className="text-xs file:mr-2 file:rounded file:border-0 file:bg-concrete-700 file:px-2 file:py-1 file:text-concrete-100"
      />
      {reference !== null && (
        <>
          <Slider
            label="Opacité"
            value={reference.opacity}
            min={0.05}
            max={1}
            step={0.05}
            format={(v) => `${String(Math.round(v * 100))} %`}
            onChange={(opacity) => {
              set({ reference: { ...reference, opacity } });
            }}
          />
          <button
            type="button"
            onClick={() => {
              set({ reference: null });
            }}
            className="self-start rounded-md border border-concrete-700 px-2 py-1 text-xs hover:border-neon-magenta"
          >
            Retirer l’image
          </button>
        </>
      )}
    </Section>
  );
}
