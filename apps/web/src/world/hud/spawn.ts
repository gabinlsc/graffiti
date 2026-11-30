import { ROOF_FLOOR_INDEX } from '@opengraffiti/shared';
import type { PlayerPose } from '../store';

/**
 * Point d'arrivée sur un étage : dans le couloir côté est, face à l'ouest.
 * Sur le toit, devant la sortie de l'édicule.
 */
export function corridorSpawn(index: number, elevation: number): PlayerPose {
  if (index === ROOF_FLOOR_INDEX) return { x: -14, y: elevation, z: 2, yaw: Math.PI / 2 };
  return { x: 18, y: elevation, z: 0, yaw: Math.PI / 2 };
}
