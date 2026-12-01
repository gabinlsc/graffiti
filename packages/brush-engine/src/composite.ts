import type { Coverage, Raster } from './raster.js';

const clampByte = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/**
 * Applique la couverture d'un trait sur un calque.
 * - `paint` : peinture opaque par-dessus (« source-over », alpha non prémultiplié) ;
 * - `erase` : la gomme retire la peinture du calque, laissant réapparaître le mur dessous.
 */
export function applyCoverage(
  raster: Raster,
  coverage: Coverage,
  color: readonly [number, number, number],
  opacity: number,
  mode: 'paint' | 'erase',
): void {
  const { data, width } = raster;
  const [r, g, b] = color;
  for (let ly = 0; ly < coverage.height; ly++) {
    const y = coverage.y0 + ly;
    for (let lx = 0; lx < coverage.width; lx++) {
      const c = coverage.values[ly * coverage.width + lx] ?? 0;
      if (c <= 0) continue;
      const a = c * opacity;
      const i = (y * width + coverage.x0 + lx) * 4;
      const dstA = (data[i + 3] ?? 0) / 255;
      if (mode === 'erase') {
        data[i + 3] = clampByte(dstA * (1 - a) * 255);
        continue;
      }
      const outA = a + dstA * (1 - a);
      if (outA <= 0) continue;
      const keep = dstA * (1 - a);
      data[i] = clampByte((r * a + (data[i] ?? 0) * keep) / outA);
      data[i + 1] = clampByte((g * a + (data[i + 1] ?? 0) * keep) / outA);
      data[i + 2] = clampByte((b * a + (data[i + 2] ?? 0) * keep) / outA);
      data[i + 3] = clampByte(outA * 255);
    }
  }
}

export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay'] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

export interface LayerInput {
  raster: Raster;
  opacity: number;
  blend: BlendMode;
  visible: boolean;
}

/** Formules de fusion W3C (Compositing and Blending), composantes entre 0 et 1. */
function blendChannel(mode: BlendMode, backdrop: number, source: number): number {
  switch (mode) {
    case 'normal':
      return source;
    case 'multiply':
      return backdrop * source;
    case 'screen':
      return backdrop + source - backdrop * source;
    case 'overlay':
      return backdrop <= 0.5 ? 2 * backdrop * source : 1 - 2 * (1 - backdrop) * (1 - source);
  }
}

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Aplatit les calques visibles, du plus bas au plus haut, dans `target`
 * (qui doit être vide ou contenir le fond voulu). Avec `region`, seul ce rectangle est
 * recalculé : l'éditeur ne recompose que la zone touchée par le trait en cours.
 */
export function compositeLayers(
  target: Raster,
  layers: readonly LayerInput[],
  region?: Region,
): Raster {
  const out = target.data;
  const x0 = Math.max(0, Math.floor(region?.x ?? 0));
  const y0 = Math.max(0, Math.floor(region?.y ?? 0));
  const x1 = Math.min(target.width, Math.ceil((region?.x ?? 0) + (region?.width ?? target.width)));
  const y1 = Math.min(
    target.height,
    Math.ceil((region?.y ?? 0) + (region?.height ?? target.height)),
  );
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    if (layer.raster.width !== target.width || layer.raster.height !== target.height) {
      throw new RangeError('Tous les calques doivent avoir la taille de la toile.');
    }
    const src = layer.raster.data;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * target.width + x) * 4;
        const sa = ((src[i + 3] ?? 0) / 255) * layer.opacity;
        if (sa <= 0) continue;
        const ba = (out[i + 3] ?? 0) / 255;
        const outA = sa + ba * (1 - sa);
        for (let c = 0; c < 3; c++) {
          const cs = (src[i + c] ?? 0) / 255;
          const cb = (out[i + c] ?? 0) / 255;
          // Couleur mélangée là où les deux couches se recouvrent, couleur source seule ailleurs.
          const mixed = (1 - ba) * cs + ba * blendChannel(layer.blend, cb, cs);
          out[i + c] = clampByte(((sa * mixed + ba * (1 - sa) * cb) / outA) * 255);
        }
        out[i + 3] = clampByte(outA * 255);
      }
    }
  }
  return target;
}
