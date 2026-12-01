import type { Raster, Region } from '@opengraffiti/brush-engine';

/** Plus petit rectangle contenant les deux zones. */
export function unionRegion(a: Region | null, b: Region): Region {
  if (a === null) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** Recopie une zone d'une image vers une autre de même taille. */
export function copyRegion(from: Raster, to: Raster, region: Region): void {
  const rowBytes = region.width * 4;
  for (let y = region.y; y < region.y + region.height; y++) {
    const start = (y * from.width + region.x) * 4;
    to.data.set(from.data.subarray(start, start + rowBytes), start);
  }
}
