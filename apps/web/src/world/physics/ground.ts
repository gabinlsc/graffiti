import type { Rect } from '@opengraffiti/shared';
import { PLAYER } from './constants';

/** Surface praticable : dalle d'étage (éventuellement trouée) ou volée d'escalier. */
export type WalkSurface =
  | { kind: 'slab'; y: number; bounds: Rect; hole: Rect | null }
  | { kind: 'ramp'; bounds: Rect; baseY: number; rise: number };

function inside(rect: Rect, x: number, z: number): boolean {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

/**
 * Hauteur d'une surface sous le point, ou null s'il n'y en a pas.
 * Les volées montent de `maxZ` (bas) vers `minZ` (haut), comme dans le générateur.
 */
function heightOf(surface: WalkSurface, x: number, z: number): number | null {
  if (!inside(surface.bounds, x, z)) return null;
  if (surface.kind === 'slab') {
    return surface.hole !== null && inside(surface.hole, x, z) ? null : surface.y;
  }
  const depth = surface.bounds.maxZ - surface.bounds.minZ;
  const progress = (surface.bounds.maxZ - z) / depth;
  return surface.baseY + surface.rise * progress;
}

/**
 * Sol sous le joueur : la surface la plus haute qui reste franchissable depuis ses pieds
 * (on monte une marche, on ne se téléporte pas sur la dalle de l'étage du dessus).
 * Renvoie -Infinity au-dessus du vide (cage d'escalier) : le joueur tombe.
 */
export function groundHeight(
  surfaces: readonly WalkSurface[],
  x: number,
  z: number,
  feetY: number,
): number {
  let best = Number.NEGATIVE_INFINITY;
  for (const surface of surfaces) {
    const h = heightOf(surface, x, z);
    if (h !== null && h <= feetY + PLAYER.stepHeight && h > best) best = h;
  }
  return best;
}
