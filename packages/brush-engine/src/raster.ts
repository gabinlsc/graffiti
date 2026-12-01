/**
 * Image RGBA en alpha non prémultiplié, 8 bits par canal, sans aucune dépendance au DOM :
 * le même code tourne dans le navigateur, dans un Web Worker et sur le serveur.
 */
export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

export function createRaster(width: number, height: number): Raster {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`Dimensions de toile invalides : ${String(width)} × ${String(height)}`);
  }
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cloneRaster(raster: Raster): Raster {
  return { width: raster.width, height: raster.height, data: new Uint8ClampedArray(raster.data) };
}

/** Empreinte FNV-1a 32 bits des pixels : deux rendus identiques ont la même empreinte. */
export function hashRaster(raster: Raster): string {
  let hash = 0x811c9dc5;
  for (const byte of raster.data) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return `${String(raster.width)}x${String(raster.height)}:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Couverture d'un trait (0 → 1) sur son rectangle englobant. Le trait est d'abord
 * entièrement tracé ici, puis appliqué en une fois au calque : les dabs qui se
 * chevauchent ne s'additionnent pas (pas de « perles » plus foncées le long du trait).
 */
export class Coverage {
  readonly values: Float64Array;

  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly width: number,
    readonly height: number,
  ) {
    this.values = new Float64Array(Math.max(0, width) * Math.max(0, height));
  }

  /** Rectangle englobant, élargi d'une marge et ramené aux limites de la toile. */
  static around(raster: Raster, minX: number, minY: number, maxX: number, maxY: number): Coverage {
    const x0 = Math.max(0, Math.floor(minX));
    const y0 = Math.max(0, Math.floor(minY));
    const x1 = Math.min(raster.width, Math.ceil(maxX) + 1);
    const y1 = Math.min(raster.height, Math.ceil(maxY) + 1);
    return new Coverage(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
  }

  private index(x: number, y: number): number {
    const lx = x - this.x0;
    const ly = y - this.y0;
    if (lx < 0 || ly < 0 || lx >= this.width || ly >= this.height) return -1;
    return ly * this.width + lx;
  }

  /** Garde la couverture la plus forte (traits pleins). */
  max(x: number, y: number, value: number): void {
    const i = this.index(x, y);
    if (i < 0) return;
    if (value > (this.values[i] ?? 0)) this.values[i] = value;
  }

  /** Accumule comme des couches successives de peinture (particules de bombe). */
  accumulate(x: number, y: number, value: number): void {
    const i = this.index(x, y);
    if (i < 0) return;
    const current = this.values[i] ?? 0;
    this.values[i] = 1 - (1 - current) * (1 - value);
  }

  get(x: number, y: number): number {
    const i = this.index(x, y);
    return i < 0 ? 0 : (this.values[i] ?? 0);
  }
}
