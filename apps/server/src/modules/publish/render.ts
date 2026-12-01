import { compositeLayers, createRaster, renderStrokes } from '@opengraffiti/brush-engine';
import { type LayerMetaDto, type Stroke, decodeStrokes } from '@opengraffiti/shared';

export interface RenderInput {
  width: number;
  height: number;
  layers: LayerMetaDto[];
  /** Traits au format binaire (ceux du brouillon). */
  strokes: Uint8Array;
}

export interface RenderOutput {
  /** Image finale RGBA (alpha non prémultiplié). */
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** Traits réellement publiés : calques visibles, sans l'esquisse. */
  strokes: Stroke[];
}

/** Calques publiés : visibles et hors esquisse, dans l'ordre d'affichage. */
export function publishedLayers(layers: readonly LayerMetaDto[]): LayerMetaDto[] {
  return layers.filter((l) => l.visible && !l.sketch);
}

/**
 * Re-rendu de vérification, avec exactement le moteur de l'éditeur : l'image publiée est
 * toujours calculée par le serveur à partir des traits, jamais reçue du navigateur.
 */
export function renderGraff(input: RenderInput): RenderOutput {
  const layers = publishedLayers(input.layers);
  const slots = new Set(layers.map((l) => l.slot));
  const strokes = decodeStrokes(input.strokes).filter((s) => slots.has(s.layer));
  const rasters = Array.from({ length: 8 }, () => createRaster(input.width, input.height));
  renderStrokes(rasters, strokes);
  const flat = compositeLayers(
    createRaster(input.width, input.height),
    layers.flatMap((l) => {
      const raster = rasters[l.slot];
      return raster === undefined
        ? []
        : [{ raster, opacity: l.opacity, blend: l.blend, visible: true }];
    }),
  );
  return { rgba: flat.data, strokes };
}
