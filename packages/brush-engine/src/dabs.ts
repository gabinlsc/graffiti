import type { Coverage } from './raster.js';

/** Profil d'un dab rond : 1 au centre, adouci entre `hardness·r` et `r` (lissage cubique). */
export function falloff(distance: number, radius: number, hardness: number): number {
  if (distance >= radius) return 0;
  const inner = radius * hardness;
  if (distance <= inner) return 1;
  const t = (distance - inner) / (radius - inner);
  return 1 - t * t * (3 - 2 * t);
}

/** Dab rond : on ne garde que la couverture la plus forte (trait plein, sans perles). */
export function roundDab(
  coverage: Coverage,
  cx: number,
  cy: number,
  radius: number,
  hardness: number,
  strength: number,
): void {
  const r = Math.max(0.5, radius);
  const minX = Math.floor(cx - r);
  const maxX = Math.ceil(cx + r);
  const minY = Math.floor(cy - r);
  const maxY = Math.ceil(cy + r);
  const r2 = r * r;
  for (let y = minY; y <= maxY; y++) {
    const dy = y + 0.5 - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      const value = falloff(Math.sqrt(d2), r, hardness) * strength;
      if (value > 0) coverage.max(x, y, value);
    }
  }
}

/**
 * Dab de rouleau : bande rectangulaire perpendiculaire au déplacement, à la texture
 * légèrement irrégulière (`grain` fournit une valeur pseudo-aléatoire par pixel).
 */
export function rollerDab(
  coverage: Coverage,
  cx: number,
  cy: number,
  halfWidth: number,
  halfThickness: number,
  dirX: number,
  dirY: number,
  strength: number,
  grain: () => number,
): void {
  // Axe de la bande : perpendiculaire à la direction du geste.
  const ax = -dirY;
  const ay = dirX;
  const reach = Math.ceil(halfWidth + halfThickness) + 1;
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) {
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
      const px = x + 0.5 - cx;
      const py = y + 0.5 - cy;
      const along = px * ax + py * ay;
      const across = px * dirX + py * dirY;
      if (
        along < -halfWidth ||
        along > halfWidth ||
        across < -halfThickness ||
        across > halfThickness
      )
        continue;
      coverage.max(x, y, strength * (0.82 + 0.18 * grain()));
    }
  }
}
