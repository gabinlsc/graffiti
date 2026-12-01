import { createRaster, hashRaster, renderStroke } from '@opengraffiti/brush-engine';
import { type Stroke, quantizeStroke } from '@opengraffiti/shared';
import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { replay } from './render.worker';

function stroke(seed: number, layer: number): Stroke {
  return quantizeStroke({
    tool: 'marker',
    layer,
    seed,
    color: [seed % 255, 40, 200],
    size: 4,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [
      { x: seed % 60, y: 5, p: 0.5, t: 0 },
      { x: 30, y: 30 + (seed % 20), p: 0.5, t: 30 },
    ],
  });
}

function reference(strokes: Stroke[], slot: number) {
  const raster = createRaster(64, 64);
  for (const s of strokes.filter((x) => x.layer === slot)) renderStroke(raster, s);
  return raster;
}

describe('rejeu d’un brouillon', () => {
  const strokes = Array.from({ length: 120 }, (_, i) => stroke(i + 1, i % 3 === 0 ? 1 : 0));

  it('reconstruit chaque calque à l’identique, avec ses points de reprise', () => {
    const result = replay(64, 64, strokes, []);
    for (const slot of [0, 1]) {
      const raster = result.rasters.find((r) => r.slot === slot);
      expect(
        hashRaster({ width: 64, height: 64, data: raster?.data ?? new Uint8ClampedArray() }),
      ).toBe(hashRaster(reference(strokes, slot)));
    }
    // 80 traits sur le calque 0 (reprise à 50), 40 sur le calque 1 (aucune).
    expect(result.checkpoints.map((c) => [c.slot, c.slotCount])).toEqual([[0, 50]]);
  });

  it('repart d’un instantané au lieu de tout rejouer', () => {
    const slot0 = strokes.filter((s) => s.layer === 0);
    const partial = createRaster(64, 64);
    for (const s of slot0.slice(0, 50)) renderStroke(partial, s);
    const result = replay(64, 64, strokes, [
      { slot: 0, slotStrokeCount: 50, data: deflateSync(new Uint8Array(partial.data.buffer)) },
    ]);
    const raster = result.rasters.find((r) => r.slot === 0);
    expect(
      hashRaster({ width: 64, height: 64, data: raster?.data ?? new Uint8ClampedArray() }),
    ).toBe(hashRaster(reference(strokes, 0)));
    expect(result.checkpoints.find((c) => c.slot === 0)?.slotCount).toBe(50);
  });

  it('ignore un instantané aux mauvaises dimensions', () => {
    const result = replay(64, 64, strokes, [
      { slot: 0, slotStrokeCount: 10, data: deflateSync(new Uint8Array(12)) },
    ]);
    const raster = result.rasters.find((r) => r.slot === 0);
    expect(
      hashRaster({ width: 64, height: 64, data: raster?.data ?? new Uint8ClampedArray() }),
    ).toBe(hashRaster(reference(strokes, 0)));
  });
});
