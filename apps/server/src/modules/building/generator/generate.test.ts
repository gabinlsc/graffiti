import { createHash } from 'node:crypto';
import {
  BUILDING_CONFIG,
  ROOF_FLOOR_INDEX,
  WALL_CODE_PATTERN,
  type WallGeometry,
} from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { type GeneratedFloor, allWalls, generateBuilding } from './generate.js';

const SEEDS = ['vertigo', 'non-regression', 'a', 'b', 'friche-42', 'béton'];

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function wallsOf(floor: GeneratedFloor, kind?: string): WallGeometry[] {
  return floor.zones
    .filter((zone) => kind === undefined || zone.kind === kind)
    .flatMap((zone) => zone.walls);
}

describe('generateBuilding — déterminisme', () => {
  it('produit exactement le même bâtiment pour la même graine', () => {
    expect(JSON.stringify(generateBuilding('vertigo'))).toBe(
      JSON.stringify(generateBuilding('vertigo')),
    );
  });

  it('produit des bâtiments différents pour des graines différentes', () => {
    expect(fingerprint(generateBuilding('a'))).not.toBe(fingerprint(generateBuilding('b')));
  });

  /**
   * Empreinte de non-régression : si ce test casse, le générateur ne produit plus le même
   * bâtiment pour une graine donnée, ce qui déplacerait les murs d'un bâtiment déjà en ligne.
   * Ne mettre à jour l'empreinte qu'en connaissance de cause (voir docs/DECISIONS.md).
   */
  it('reste identique à l’empreinte de référence', () => {
    const building = generateBuilding('non-regression');
    expect(allWalls(building)).toHaveLength(1059);
    expect(fingerprint(building)).toBe(
      '553c9d46f0ca5226b8d251155d838956355c0fc9a3e1e3912ed69651b6f494aa',
    );
  });

  it('refuse une graine vide', () => {
    expect(() => generateBuilding('  ')).toThrow(RangeError);
  });
});

describe.each(SEEDS)('generateBuilding — invariants (graine « %s »)', (seed) => {
  const building = generateBuilding(seed);
  const walls = allWalls(building);

  it('contient le sous-sol, le rez-de-chaussée, 12 étages et le toit', () => {
    expect(building.floors.map((f) => f.index)).toEqual(
      Array.from({ length: ROOF_FLOOR_INDEX + 2 }, (_, i) => i - 1),
    );
    expect(building.floors.at(-1)?.name).toBe('Toit');
  });

  it('compte environ 1 000 murs, dont environ 250 extérieurs', () => {
    expect(walls.length).toBeGreaterThanOrEqual(950);
    expect(walls.length).toBeLessThanOrEqual(1250);
    const exterior = walls.filter((w) => w.exterior).length;
    expect(exterior).toBeGreaterThanOrEqual(220);
    expect(exterior).toBeLessThanOrEqual(320);
  });

  it('compte 40 à 75 murs intérieurs par étage et environ 30 sur le toit', () => {
    for (const floor of building.floors) {
      const interior = wallsOf(floor).filter((w) => !w.exterior).length;
      if (floor.index === ROOF_FLOOR_INDEX) {
        expect(wallsOf(floor, 'ROOF').length).toBeGreaterThanOrEqual(25);
        expect(wallsOf(floor, 'ROOF').length).toBeLessThanOrEqual(45);
      } else {
        expect(interior).toBeGreaterThanOrEqual(38);
        expect(interior).toBeLessThanOrEqual(75);
      }
    }
  });

  it('attribue des codes uniques, au bon format et cohérents avec la zone', () => {
    const codes = walls.map((w) => w.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const floor of building.floors) {
      for (const zone of floor.zones) {
        for (const wall of zone.walls) {
          expect(wall.code).toMatch(WALL_CODE_PATTERN);
          expect(wall.code).toContain(`-${floor.code}-${zone.code}-`);
        }
      }
    }
  });

  it('calcule des toiles dans les limites', () => {
    for (const wall of walls) {
      expect(wall.widthM).toBeGreaterThanOrEqual(BUILDING_CONFIG.minFaceWidth);
      expect(wall.widthM).toBeLessThanOrEqual(BUILDING_CONFIG.maxFaceWidth);
      expect(wall.canvasW).toBe(Math.round(wall.widthM * BUILDING_CONFIG.pxPerMeter));
      expect(wall.canvasH).toBe(Math.round(wall.heightM * BUILDING_CONFIG.pxPerMeter));
      expect(wall.canvasW).toBeLessThanOrEqual(BUILDING_CONFIG.maxCanvasPx);
    }
  });

  it('place chaque mur dans l’emprise du bâtiment', () => {
    const { width, depth } = BUILDING_CONFIG.footprint;
    for (const wall of walls) {
      expect(Math.abs(wall.position.x)).toBeLessThanOrEqual(width / 2);
      expect(Math.abs(wall.position.z)).toBeLessThanOrEqual(depth / 2);
    }
  });

  it('ne superpose jamais deux toiles sur le même plan', () => {
    // Deux faces de même orientation, sur le même plan et à la même hauteur ne se chevauchent pas
    // (tolérance de 3 mm : centres et largeurs sont arrondis au millimètre séparément).
    const groups = new Map<string, { from: number; to: number; code: string }[]>();
    for (const wall of walls) {
      const alongX = Math.abs(Math.sin(wall.yaw)) < 0.5;
      const plane = alongX ? wall.position.z : wall.position.x;
      const along = alongX ? wall.position.x : wall.position.z;
      const key = `${wall.yaw}|${plane}|${wall.position.y}`;
      const list = groups.get(key) ?? [];
      list.push({ from: along - wall.widthM / 2, to: along + wall.widthM / 2, code: wall.code });
      groups.set(key, list);
    }
    for (const list of groups.values()) {
      list.sort((a, b) => a.from - b.from);
      for (let i = 1; i < list.length; i++) {
        const previous = list[i - 1];
        const current = list[i];
        if (previous === undefined || current === undefined) continue;
        expect(current.from, `${previous.code} / ${current.code}`).toBeGreaterThanOrEqual(
          previous.to - 3e-3,
        );
      }
    }
  });

  it('aligne la cage d’escalier verticalement sur tous les étages', () => {
    const stairwells = building.floors
      .filter((f) => f.index !== ROOF_FLOOR_INDEX)
      .map((f) => f.zones.find((z) => z.kind === 'STAIRWELL')?.bounds);
    expect(stairwells.every((b) => JSON.stringify(b) === JSON.stringify(stairwells[0]))).toBe(true);
    const stairs = building.floors.flatMap((f) => f.decor.filter((d) => d.kind === 'stairs'));
    expect(stairs).toHaveLength(ROOF_FLOOR_INDEX + 1);
  });

  it('respecte le nombre de salles par étage', () => {
    for (const floor of building.floors) {
      const rooms = floor.zones.filter((z) => z.kind === 'ROOM').length;
      if (floor.index >= 0 && floor.index < ROOF_FLOOR_INDEX) {
        expect(rooms).toBeGreaterThanOrEqual(BUILDING_CONFIG.roomsPerFloor.min);
        expect(rooms).toBeLessThanOrEqual(BUILDING_CONFIG.roomsPerFloor.max);
      }
    }
    expect(
      building.floors[0]?.zones.filter((z) => z.kind === 'BASEMENT').length,
    ).toBeGreaterThanOrEqual(BUILDING_CONFIG.basementRooms.min);
  });
});
