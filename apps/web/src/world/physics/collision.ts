import type { Box } from '@opengraffiti/shared';
import { PLAYER } from './constants';

/** Obstacle vertical aligné sur les axes (morceau de mur, gaine, cuve…). */
export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

/** Les dalles (volumes plats) portent le joueur ; seuls les volumes hauts le bloquent. */
const MIN_OBSTACLE_HEIGHT = 0.5;

export function collidersFromStructure(boxes: readonly Box[]): Collider[] {
  return boxes
    .filter((box) => box.size.y >= MIN_OBSTACLE_HEIGHT)
    .map((box) => ({
      minX: box.center.x - box.size.x / 2,
      maxX: box.center.x + box.size.x / 2,
      minZ: box.center.z - box.size.z / 2,
      maxZ: box.center.z + box.size.z / 2,
      minY: box.center.y - box.size.y / 2,
      maxY: box.center.y + box.size.y / 2,
    }));
}

/** Le cercle du joueur (plan XZ) chevauche-t-il l'obstacle, à hauteur du corps ? */
function hits(x: number, z: number, feetY: number, c: Collider): boolean {
  if (feetY + PLAYER.bodyTop <= c.minY || feetY + PLAYER.bodyBottom >= c.maxY) return false;
  const nearestX = Math.max(c.minX, Math.min(x, c.maxX));
  const nearestZ = Math.max(c.minZ, Math.min(z, c.maxZ));
  const dx = x - nearestX;
  const dz = z - nearestZ;
  return dx * dx + dz * dz < PLAYER.radius * PLAYER.radius;
}

function blocked(x: number, z: number, feetY: number, colliders: readonly Collider[]): boolean {
  return colliders.some((c) => hits(x, z, feetY, c));
}

/**
 * Déplace le joueur en glissant le long des obstacles : on applique X puis Z
 * séparément, et on annule seulement la composante qui entrerait dans un mur.
 * Les pas sont découpés pour ne jamais traverser un mur fin à grande vitesse.
 */
export function moveWithCollisions(
  position: { x: number; z: number },
  delta: { x: number; z: number },
  feetY: number,
  colliders: readonly Collider[],
): { x: number; z: number } {
  const maxStep = PLAYER.radius / 2;
  const steps = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.z) / maxStep));
  let { x, z } = position;
  for (let i = 0; i < steps; i++) {
    const nx = x + delta.x / steps;
    if (!blocked(nx, z, feetY, colliders)) x = nx;
    const nz = z + delta.z / steps;
    if (!blocked(x, nz, feetY, colliders)) z = nz;
  }
  return { x, z };
}
