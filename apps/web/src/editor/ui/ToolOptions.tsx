import { BUILTIN_STENCILS } from '@opengraffiti/brush-engine';
import { CAPS, type Cap } from '@opengraffiti/shared';
import { SIZE_MAX, SIZE_MIN, useEditor } from '../store';
import { TOOL_INFO } from '../tools';
import { Section, Segmented, Slider } from './fields';

const CAP_LABEL: Record<Cap, string> = {
  fine: 'Fin',
  medium: 'Moyen',
  wide: 'Large',
  calligraphy: 'Calligraphique',
};
const STENCIL_LABEL: Record<string, string> = {
  cercle: 'Cercle',
  anneau: 'Anneau',
  etoile: 'Étoile',
  fleche: 'Flèche',
  eclair: 'Éclair',
  coeur: 'Cœur',
  damier: 'Damier',
};

const percent = (v: number) => `${String(Math.round(v * 100))} %`;

/** Réglages de l'outil courant. */
export function ToolOptions() {
  const s = useEditor();
  const paints = !['eyedropper'].includes(s.tool);
  return (
    <Section title={TOOL_INFO[s.tool].label}>
      {paints && s.tool !== 'fill' && (
        <Slider
          label="Taille"
          value={s.size}
          min={SIZE_MIN}
          max={SIZE_MAX}
          format={(v) => `${String(v)} px`}
          onChange={(size) => {
            s.set({ size });
          }}
        />
      )}
      {paints && s.tool !== 'eraser' && (
        <Slider
          label="Pression"
          value={s.opacity}
          min={0.05}
          max={1}
          step={0.05}
          format={percent}
          onChange={(opacity) => {
            s.set({ opacity });
          }}
        />
      )}
      {(s.tool === 'spray' ||
        s.tool === 'stencil' ||
        (s.tool === 'shape' && s.shapeStyle === 'spray')) && (
        <Segmented
          label="Embout"
          value={s.cap}
          options={CAPS.map((c) => ({ value: c, label: CAP_LABEL[c] }))}
          onChange={(cap) => {
            s.set({ cap });
          }}
        />
      )}
      {['spray', 'marker', 'brush', 'roller', 'eraser'].includes(s.tool) && (
        <Slider
          label="Stabilisateur"
          value={s.stabilizer}
          min={0}
          max={10}
          onChange={(stabilizer) => {
            s.set({ stabilizer });
          }}
        />
      )}
      {s.tool === 'fill' && (
        <Slider
          label="Tolérance"
          value={s.tolerance}
          min={0}
          max={255}
          onChange={(tolerance) => {
            s.set({ tolerance });
          }}
        />
      )}
      {s.tool === 'shape' && (
        <>
          <Segmented
            label="Forme"
            value={s.shapeKind}
            options={[
              { value: 'line', label: 'Ligne' },
              { value: 'rect', label: 'Rectangle' },
              { value: 'ellipse', label: 'Ellipse' },
            ]}
            onChange={(shapeKind) => {
              s.set({ shapeKind });
            }}
          />
          <Segmented
            label="Rendu"
            value={s.shapeStyle}
            options={[
              { value: 'spray', label: 'Bombé' },
              { value: 'marker', label: 'Net' },
            ]}
            onChange={(shapeStyle) => {
              s.set({ shapeStyle });
            }}
          />
        </>
      )}
      {s.tool === 'stencil' && (
        <>
          <Segmented
            label="Pochoir"
            value={s.stencilId}
            options={Object.keys(BUILTIN_STENCILS).map((id) => ({
              value: id,
              label: STENCIL_LABEL[id] ?? id,
            }))}
            onChange={(stencilId) => {
              s.set({ stencilId });
            }}
          />
          <Slider
            label="Taille du pochoir"
            value={s.stencilSize}
            min={20}
            max={1200}
            step={10}
            format={(v) => `${String(v)} px`}
            onChange={(stencilSize) => {
              s.set({ stencilSize });
            }}
          />
          <p className="text-xs text-concrete-400">
            Le pochoir se pose là où tu commences à bomber.
          </p>
        </>
      )}
      {s.tool === 'eyedropper' && (
        <p className="text-xs text-concrete-400">
          Clique sur la peinture pour en prendre la couleur (ou maintiens Alt avec n’importe quel
          outil).
        </p>
      )}
      {['spray', 'marker', 'brush', 'roller'].includes(s.tool) && (
        <p className="text-xs text-concrete-400">
          Maj : ligne droite. Reste immobile avec la bombe pour faire couler.
        </p>
      )}
    </Section>
  );
}
