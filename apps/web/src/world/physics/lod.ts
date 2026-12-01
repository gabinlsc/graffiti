import { BUILDING_CONFIG } from '@opengraffiti/shared';

export type TextureLevel = 'thumb' | 'medium' | 'full';

/** Niveau de texture d'un graff selon la distance caméra-mur (mètres). */
export function textureLevel(distance: number): TextureLevel {
  if (distance < 6) return 'full';
  if (distance < 20) return 'medium';
  return 'thumb';
}

/** Étages chargés en détail : l'étage courant et ses voisins immédiats. */
export function detailedFloors(current: number, available: readonly number[]): number[] {
  return available.filter((index) => Math.abs(index - current) <= 1);
}

/** Étage occupé d'après la hauteur des pieds (arrondi au niveau le plus proche). */
export function floorAt(feetY: number, available: readonly number[]): number {
  if (available.length === 0) return 0;
  const raw = Math.round(feetY / BUILDING_CONFIG.floorHeight);
  const min = Math.min(...available);
  const max = Math.max(...available);
  return Math.max(min, Math.min(max, raw));
}

/** Point d'observation face à un mur : à `distance` mètres devant sa face, au niveau du sol. */
export function viewpointFor(
  wall: { position: { x: number; z: number }; yaw: number },
  floorElevation: number,
  distance = 2.4,
): { x: number; y: number; z: number; yaw: number } {
  return {
    x: wall.position.x + Math.sin(wall.yaw) * distance,
    y: floorElevation,
    z: wall.position.z + Math.cos(wall.yaw) * distance,
    // La caméra regarde vers -normale, ce qui correspond à un yaw égal à celui du mur.
    yaw: wall.yaw,
  };
}
