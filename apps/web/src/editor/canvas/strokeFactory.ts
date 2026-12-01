import { shapePoints, smoothPoints } from '@opengraffiti/brush-engine';
import {
  type Stroke,
  type StrokePoint,
  type Tool,
  hexToRgb,
  quantizeStroke,
} from '@opengraffiti/shared';
import type { EditorState, EditorTool } from '../store';

/** Outil du moteur correspondant à l'outil choisi dans l'interface. */
export function engineTool(state: Pick<EditorState, 'tool' | 'shapeStyle'>): Tool | null {
  const map: Partial<Record<EditorTool, Tool>> = {
    spray: 'spray',
    marker: 'marker',
    brush: 'brush',
    roller: 'roller',
    eraser: 'eraser',
    stencil: 'stencil',
    fill: 'fill',
  };
  if (state.tool === 'shape') return state.shapeStyle;
  return map[state.tool] ?? null;
}

/** Graine aléatoire de chaque nouveau trait (le rendu est ensuite figé par elle). */
export function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
}

export interface StrokeDraft {
  tool: Tool;
  seed: number;
  raw: StrokePoint[];
  /** Ligne droite forcée (touche Maj) ou forme : seuls le début et la fin comptent. */
  straight: boolean;
  stencilCenter: { x: number; y: number } | null;
}

/** Points du trait tels qu'ils seront enregistrés : stabilisés, ou réduits à une ligne/forme. */
export function draftPoints(
  draft: StrokeDraft,
  state: Pick<EditorState, 'stabilizer' | 'tool' | 'shapeKind'>,
): StrokePoint[] {
  const first = draft.raw[0];
  const last = draft.raw.at(-1);
  if (first === undefined || last === undefined) return [];
  if (state.tool === 'shape') return shapePoints(state.shapeKind, first, last, first.p);
  if (draft.straight) {
    return [first, { ...last, t: Math.max(last.t, first.t + 1) }];
  }
  return state.stabilizer > 0 ? smoothPoints(draft.raw, state.stabilizer) : draft.raw;
}

/** Trait complet (quantifié comme au stockage : l'aperçu est identique au rendu final). */
export function buildStroke(
  draft: StrokeDraft,
  state: Pick<
    EditorState,
    | 'stabilizer'
    | 'tool'
    | 'shapeKind'
    | 'color'
    | 'size'
    | 'opacity'
    | 'cap'
    | 'tolerance'
    | 'stencilId'
    | 'stencilSize'
    | 'activeSlot'
  >,
): Stroke {
  const half = state.stencilSize / 2;
  return quantizeStroke({
    tool: draft.tool,
    layer: state.activeSlot,
    seed: draft.seed,
    color: hexToRgb(state.color),
    size: state.size,
    opacity: state.opacity,
    cap: state.cap,
    tolerance: state.tolerance,
    stencil:
      draft.tool === 'stencil' && draft.stencilCenter !== null
        ? {
            id: state.stencilId,
            x: draft.stencilCenter.x - half,
            y: draft.stencilCenter.y - half,
            width: state.stencilSize,
            height: state.stencilSize,
          }
        : null,
    points: draftPoints(draft, state),
  });
}
