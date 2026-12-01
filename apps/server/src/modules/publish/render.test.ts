import {
  compositeLayers,
  createRaster,
  hashRaster,
  renderStroke,
} from '@opengraffiti/brush-engine';
import {
  type LayerMetaDto,
  type Stroke,
  encodeStrokes,
  quantizeStroke,
} from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { publishedLayers, renderGraff } from './render.js';

const layer = (slot: number, patch: Partial<LayerMetaDto> = {}): LayerMetaDto => ({
  slot,
  name: `Calque ${String(slot)}`,
  visible: true,
  locked: false,
  opacity: 1,
  blend: 'normal',
  sketch: false,
  ...patch,
});

function stroke(layerSlot: number, seed: number): Stroke {
  return quantizeStroke({
    tool: 'marker',
    layer: layerSlot,
    seed,
    color: [200, 40, 90],
    size: 6,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [
      { x: 5, y: 5 + seed, p: 0.5, t: 0 },
      { x: 50, y: 20 + seed, p: 0.5, t: 20 },
    ],
  });
}

describe('rendu de publication', () => {
  const layers = [layer(0), layer(1, { visible: false }), layer(7, { sketch: true })];
  const strokes = [stroke(0, 1), stroke(1, 2), stroke(7, 3)];

  it('ne publie que les calques visibles, sans l’esquisse', () => {
    expect(publishedLayers(layers).map((l) => l.slot)).toEqual([0]);
    const out = renderGraff({ width: 64, height: 48, layers, strokes: encodeStrokes(strokes) });
    expect(out.strokes).toEqual([stroke(0, 1)]);
  });

  it('produit exactement les pixels du moteur', () => {
    const out = renderGraff({ width: 64, height: 48, layers, strokes: encodeStrokes(strokes) });
    const expected = createRaster(64, 48);
    renderStroke(expected, stroke(0, 1));
    const flat = compositeLayers(createRaster(64, 48), [
      { raster: expected, opacity: 1, blend: 'normal', visible: true },
    ]);
    expect(hashRaster({ width: 64, height: 48, data: out.rgba })).toBe(hashRaster(flat));
  });
});
