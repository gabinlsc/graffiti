import {
  type GeneratedBuilding,
  type GeneratedFloor,
  generateBuilding,
} from './generator/generate.js';

/**
 * La géométrie de décor (volumes, escaliers, lumières) n'est pas stockée en base :
 * elle se recalcule à l'identique depuis la graine. On la garde en mémoire, par graine.
 */
const cache = new Map<string, GeneratedBuilding>();

export function generatedBuilding(seed: string): GeneratedBuilding {
  let building = cache.get(seed);
  if (building === undefined) {
    building = generateBuilding(seed);
    cache.set(seed, building);
  }
  return building;
}

export function generatedFloor(seed: string, index: number): GeneratedFloor | undefined {
  return generatedBuilding(seed).floors.find((floor) => floor.index === index);
}
