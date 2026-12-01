import { createRaster } from '@opengraffiti/brush-engine';
import { describe, expect, it } from 'vitest';
import { copyRegion, unionRegion } from './regions';

describe('zones', () => {
  it('réunit deux zones', () => {
    expect(unionRegion(null, { x: 1, y: 2, width: 3, height: 4 })).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
    expect(
      unionRegion({ x: 0, y: 0, width: 2, height: 2 }, { x: 5, y: 1, width: 1, height: 5 }),
    ).toEqual({
      x: 0,
      y: 0,
      width: 6,
      height: 6,
    });
  });

  it('recopie uniquement la zone demandée', () => {
    const from = createRaster(3, 3);
    from.data.fill(9);
    const to = createRaster(3, 3);
    copyRegion(from, to, { x: 1, y: 1, width: 1, height: 1 });
    expect(to.data[(1 * 3 + 1) * 4]).toBe(9);
    expect(to.data[0]).toBe(0);
  });
});
