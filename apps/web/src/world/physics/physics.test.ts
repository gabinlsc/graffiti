import type { Rect } from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { collidersFromStructure, moveWithCollisions } from './collision';
import { type WalkSurface, groundHeight } from './ground';
import { intentFromKeys, moveVector } from './input';
import { detailedFloors, floorAt, textureLevel, viewpointFor } from './lod';

/** Mur de 0,2 m d'épaisseur à x = 2, de z = -5 à 5, sur 3 m de haut. */
const wall = collidersFromStructure([
  { center: { x: 2, y: 1.5, z: 0 }, size: { x: 0.2, y: 3, z: 10 }, material: 'plaster' },
  { center: { x: 0, y: -0.15, z: 0 }, size: { x: 20, y: 0.3, z: 20 }, material: 'slab' },
]);

describe('collisions', () => {
  it('ignore les dalles et garde les murs', () => {
    expect(wall).toHaveLength(1);
  });

  it('arrête le joueur contre un mur', () => {
    const end = moveWithCollisions({ x: 0, z: 0 }, { x: 5, z: 0 }, 0, wall);
    expect(end.x).toBeLessThan(2 - 0.1 - 0.29);
    expect(end.x).toBeGreaterThan(1);
  });

  it('glisse le long du mur', () => {
    const end = moveWithCollisions({ x: 1.5, z: 0 }, { x: 1, z: 2 }, 0, wall);
    expect(end.z).toBeCloseTo(2);
    expect(end.x).toBeLessThan(1.6);
  });

  it('ne traverse pas un mur fin même très vite', () => {
    const end = moveWithCollisions({ x: 0, z: 0 }, { x: 50, z: 0 }, 0, wall);
    expect(end.x).toBeLessThan(2);
  });

  it('ignore un mur d’un autre étage', () => {
    const end = moveWithCollisions({ x: 0, z: 0 }, { x: 5, z: 0 }, 3.5, wall);
    expect(end.x).toBeCloseTo(5);
  });
});

describe('sol et escaliers', () => {
  const floor = (y: number, hole: Rect | null): WalkSurface => ({
    kind: 'slab',
    y,
    bounds: { minX: -10, minZ: -10, maxX: 10, maxZ: 10 },
    hole,
  });
  const stairs = { minX: 0, minZ: -6, maxX: 2, maxZ: 0 };
  const surfaces: WalkSurface[] = [
    floor(0, null),
    floor(3.5, stairs),
    { kind: 'ramp', bounds: stairs, baseY: 0, rise: 3.5 },
  ];

  it('pose le joueur sur la dalle de son étage, pas sur celle du dessus', () => {
    expect(groundHeight(surfaces, 5, 5, 0)).toBe(0);
  });

  it('fait monter l’escalier progressivement', () => {
    expect(groundHeight(surfaces, 1, -3, 1.6)).toBeCloseTo(1.75);
    expect(groundHeight(surfaces, 1, -6, 3.3)).toBeCloseTo(3.5);
  });

  it('dépose sur l’étage supérieur en haut de la volée', () => {
    expect(groundHeight(surfaces, 2.5, -5.9, 3.5)).toBe(3.5);
  });

  it('fait tomber dans la trémie depuis l’étage supérieur', () => {
    // Au-dessus du bas de la volée, la dalle est trouée : on retombe sur la rampe.
    expect(groundHeight(surfaces, 1, -0.5, 3.5)).toBeCloseTo(0.29, 1);
  });

  it('renvoie le vide hors de toute surface', () => {
    expect(groundHeight(surfaces, 50, 50, 0)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe('clavier', () => {
  it('lit les touches physiques (ZQSD en AZERTY = WASD en QWERTY)', () => {
    expect(intentFromKeys(new Set(['KeyW', 'KeyD', 'ShiftLeft']))).toEqual({
      forward: 1,
      strafe: 1,
      run: true,
    });
    expect(intentFromKeys(new Set(['KeyW', 'KeyS']))).toEqual({
      forward: 0,
      strafe: 0,
      run: false,
    });
  });

  it('avance dans la direction du regard, à vitesse constante en diagonale', () => {
    const ahead = moveVector({ forward: 1, strafe: 0, run: false }, 0, 2, 1);
    expect(ahead.x).toBeCloseTo(0);
    expect(ahead.z).toBeCloseTo(-2);
    const turned = moveVector({ forward: 1, strafe: 0, run: false }, Math.PI / 2, 2, 1);
    expect(turned.x).toBeCloseTo(-2);
    const diagonal = moveVector({ forward: 1, strafe: 1, run: false }, 0, 2, 1);
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(2);
  });
});

describe('niveaux de détail', () => {
  it('choisit la texture selon la distance', () => {
    expect(textureLevel(3)).toBe('full');
    expect(textureLevel(10)).toBe('medium');
    expect(textureLevel(40)).toBe('thumb');
  });

  it('détaille l’étage courant et ses voisins', () => {
    expect(detailedFloors(0, [-1, 0, 1, 2, 3])).toEqual([-1, 0, 1]);
    expect(detailedFloors(13, [11, 12, 13])).toEqual([12, 13]);
  });

  it('déduit l’étage de la hauteur des pieds', () => {
    expect(floorAt(7, [-1, 0, 1, 2, 3])).toBe(2);
    expect(floorAt(-3.5, [-1, 0, 1])).toBe(-1);
    expect(floorAt(100, [-1, 0, 1])).toBe(1);
  });

  it('place le point de vue face au mur', () => {
    const view = viewpointFor({ position: { x: 0, z: 0 }, yaw: 0 }, 7);
    expect(view).toEqual({ x: 0, y: 7, z: 2.4, yaw: 0 });
  });
});
