import { BLEND_MODES, type BlendMode } from '@opengraffiti/brush-engine';
import { STROKE_LIMITS } from '@opengraffiti/shared';
import { useState } from 'react';
import type { EditorDocument } from '../document';
import { useEditor } from '../store';
import { Section } from './fields';

const BLEND_LABEL: Record<BlendMode, string> = {
  normal: 'Normal',
  multiply: 'Produit',
  screen: 'Superposition claire',
  overlay: 'Incrustation',
};

/**
 * Calques (8 au plus) : ajout, suppression, renommage, ordre (glisser ou flèches),
 * visibilité, verrou, opacité, mode de fusion. L'esquisse n'est jamais publiée.
 */
export function LayersPanel({ doc, onChange }: { doc: EditorDocument; onChange: () => void }) {
  const active = useEditor((s) => s.activeSlot);
  const set = useEditor((s) => s.set);
  useEditor((s) => s.revision);
  const [dragged, setDragged] = useState<number | null>(null);
  const ordered = [...doc.layers].reverse();
  const current = doc.layer(active);

  const update = (fn: () => void) => {
    fn();
    onChange();
  };

  return (
    <Section title={`Calques (${String(doc.layers.length)}/${String(STROKE_LIMITS.maxLayers)})`}>
      <ul className="flex flex-col gap-1">
        {ordered.map((layer) => (
          <li
            key={layer.slot}
            draggable
            onDragStart={() => {
              setDragged(layer.slot);
            }}
            onDragOver={(event) => {
              event.preventDefault();
            }}
            onDrop={() => {
              if (dragged === null || dragged === layer.slot) return;
              update(() => {
                doc.moveLayer(
                  dragged,
                  doc.layers.findIndex((l) => l.slot === layer.slot),
                );
              });
              setDragged(null);
            }}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-sm ${layer.slot === active ? 'border-neon-cyan bg-neon-cyan/10' : 'border-concrete-700'}`}
          >
            <button
              type="button"
              aria-label={layer.visible ? `Masquer ${layer.name}` : `Afficher ${layer.name}`}
              aria-pressed={layer.visible}
              onClick={() => {
                update(() => {
                  doc.updateLayer(layer.slot, { visible: !layer.visible });
                });
              }}
              className="w-6 text-center"
            >
              {layer.visible ? '👁' : '◌'}
            </button>
            <button
              type="button"
              aria-label={
                layer.locked ? `Déverrouiller ${layer.name}` : `Verrouiller ${layer.name}`
              }
              aria-pressed={layer.locked}
              onClick={() => {
                update(() => {
                  doc.updateLayer(layer.slot, { locked: !layer.locked });
                });
              }}
              className="w-6 text-center"
            >
              {layer.locked ? '🔒' : '🔓'}
            </button>
            <input
              aria-label="Nom du calque"
              value={layer.name}
              onFocus={() => {
                set({ activeSlot: layer.slot });
              }}
              onChange={(event) => {
                update(() => {
                  doc.updateLayer(layer.slot, { name: event.target.value.slice(0, 30) });
                });
              }}
              className={`min-w-0 flex-1 bg-transparent px-1 outline-none ${layer.sketch ? 'italic text-concrete-400' : ''}`}
            />
            <button
              type="button"
              aria-label={`Choisir ${layer.name}`}
              onClick={() => {
                set({ activeSlot: layer.slot });
              }}
              className="text-xs text-concrete-400 hover:text-neon-cyan"
            >
              {layer.slot === active ? 'actif' : 'choisir'}
            </button>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          disabled={doc.layers.length >= STROKE_LIMITS.maxLayers}
          onClick={() => {
            update(() => {
              const meta = doc.addLayer(active);
              if (meta !== null) set({ activeSlot: meta.slot });
            });
          }}
          className="rounded-md border border-concrete-700 px-2 py-1 text-xs hover:border-neon-cyan disabled:opacity-40"
        >
          + Calque
        </button>
        {(['up', 'down'] as const).map((dir) => (
          <button
            key={dir}
            type="button"
            aria-label={dir === 'up' ? 'Monter le calque' : 'Descendre le calque'}
            onClick={() => {
              const index = doc.layers.findIndex((l) => l.slot === active);
              update(() => {
                doc.moveLayer(active, index + (dir === 'up' ? 1 : -1));
              });
            }}
            className="rounded-md border border-concrete-700 px-2 py-1 text-xs hover:border-neon-cyan"
          >
            {dir === 'up' ? '↑' : '↓'}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            if (current === undefined) return;
            if (
              !window.confirm(
                `Supprimer « ${current.name} » et tout ce qu’il contient ? Cette action ne s’annule pas.`,
              )
            )
              return;
            try {
              update(() => {
                doc.removeLayer(active);
              });
              set({ activeSlot: doc.layers.find((l) => !l.sketch)?.slot ?? 0 });
            } catch (error) {
              window.alert(error instanceof Error ? error.message : 'Suppression impossible.');
            }
          }}
          className="rounded-md border border-concrete-700 px-2 py-1 text-xs hover:border-neon-magenta"
        >
          Supprimer
        </button>
      </div>

      {current !== undefined && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-concrete-400">
            Opacité du calque : {Math.round(current.opacity * 100)} %
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={current.opacity}
              onChange={(event) => {
                update(() => {
                  doc.updateLayer(active, { opacity: Number(event.target.value) });
                });
              }}
              className="accent-neon-cyan"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-concrete-400">
            Fusion
            <select
              value={current.blend}
              onChange={(event) => {
                update(() => {
                  doc.updateLayer(active, { blend: event.target.value as BlendMode });
                });
              }}
              className="rounded border border-concrete-700 bg-concrete-950 px-2 py-1 text-concrete-100"
            >
              {BLEND_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {BLEND_LABEL[mode]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </Section>
  );
}
