import type { Stroke } from '@opengraffiti/shared';
import type { Raster } from './raster.js';
import { BUILTIN_STENCILS, type StencilMask } from './stencils.js';
import { renderFill, renderRoller, renderSolid, renderSpray } from './tools.js';

export interface RenderContext {
  /** Pochoirs importés par les utilisateurs, en plus de la bibliothèque intégrée. */
  stencils?: ReadonlyMap<string, StencilMask>;
}

const builtinCache = new Map<string, StencilMask>();

function resolveStencil(id: string, context: RenderContext): StencilMask | null {
  const custom = context.stencils?.get(id);
  if (custom !== undefined) return custom;
  let mask = builtinCache.get(id);
  if (mask === undefined) {
    const make = BUILTIN_STENCILS[id];
    if (make === undefined) return null;
    mask = make();
    builtinCache.set(id, mask);
  }
  return mask;
}

/**
 * Rend un trait sur le calque. Fonction pure par rapport à ses entrées : même calque,
 * même trait → mêmes pixels, sur n'importe quelle plateforme.
 */
export function renderStroke(raster: Raster, stroke: Stroke, context: RenderContext = {}): void {
  switch (stroke.tool) {
    case 'spray':
      renderSpray(raster, stroke, null);
      return;
    case 'stencil': {
      // Pochoir inconnu : rien ne passe, plutôt que de peindre hors du masque.
      const mask = stroke.stencil === null ? null : resolveStencil(stroke.stencil.id, context);
      if (mask !== null) renderSpray(raster, stroke, mask);
      return;
    }
    case 'marker':
    case 'brush':
    case 'eraser':
      renderSolid(raster, stroke, stroke.tool);
      return;
    case 'roller':
      renderRoller(raster, stroke);
      return;
    case 'fill':
      renderFill(raster, stroke);
      return;
  }
}

/** Rejoue une liste de traits, chacun sur son calque (index dans `layers`). */
export function renderStrokes(
  layers: readonly Raster[],
  strokes: readonly Stroke[],
  context: RenderContext = {},
): void {
  for (const stroke of strokes) {
    const layer = layers[stroke.layer];
    if (layer === undefined) throw new RangeError(`Calque ${String(stroke.layer)} inexistant.`);
    renderStroke(layer, stroke, context);
  }
}
