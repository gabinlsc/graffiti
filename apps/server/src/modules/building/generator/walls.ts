import type { Box, Rect, SurfaceType, Vec3 } from '@opengraffiti/shared';
import { BUILDING_CONFIG } from '@opengraffiti/shared';

/**
 * Modèle « mur physique » : un volume aligné sur un axe, percé d'ouvertures.
 * On en déduit à la fois le décor plein (morceaux de mur, linteaux, allèges)
 * et les faces peignables de chaque côté. Les toiles sont donc toujours posées
 * exactement sur une surface réelle du bâtiment.
 */

/** 'x' : le mur court le long de X, à la cote Z = at. 'z' : le long de Z, à X = at. */
export type Axis = 'x' | 'z';

export interface Opening {
  from: number;
  to: number;
  /** Hauteurs relatives au pied du mur. */
  bottom: number;
  top: number;
  kind: 'door' | 'window' | 'elevator';
}

export interface PhysicalWall {
  axis: Axis;
  at: number;
  from: number;
  to: number;
  thickness: number;
  baseY: number;
  height: number;
  openings: Opening[];
  material: Box['material'];
}

/** Ce sur quoi donne une face : zone, matériau, intérieur ou extérieur. */
export interface FaceTarget {
  zoneCode: string;
  surface: SurfaceType;
  exterior: boolean;
}

export type ZoneLookup = (x: number, z: number) => FaceTarget | null;

/** Face peignable avant numérotation. */
export interface RawFace extends FaceTarget {
  position: Vec3;
  yaw: number;
  widthM: number;
  heightM: number;
}

/** Distance à laquelle on sonde la zone devant une face. */
const PROBE = 0.05;
const EPSILON = 1e-6;

function overlaps(a: number, b: number, opening: Opening): boolean {
  return a < opening.to - EPSILON && b > opening.from + EPSILON;
}

function sameTarget(a: FaceTarget, b: FaceTarget): boolean {
  return a.zoneCode === b.zoneCode && a.surface === b.surface && a.exterior === b.exterior;
}

/** Normale (sin yaw, cos yaw) : +Z → 0, −Z → π, +X → π/2, −X → −π/2. */
function yawFor(axis: Axis, side: 1 | -1): number {
  if (axis === 'x') return side === 1 ? 0 : Math.PI;
  return side === 1 ? Math.PI / 2 : -Math.PI / 2;
}

function point(axis: Axis, along: number, y: number, across: number): Vec3 {
  return axis === 'x' ? { x: along, y, z: across } : { x: across, y, z: along };
}

function boxAlong(
  axis: Axis,
  from: number,
  to: number,
  at: number,
  thickness: number,
  bottom: number,
  top: number,
  material: Box['material'],
): Box {
  const length = to - from;
  const height = top - bottom;
  return {
    center: point(axis, (from + to) / 2, (bottom + top) / 2, at),
    size:
      axis === 'x'
        ? { x: length, y: height, z: thickness }
        : { x: thickness, y: height, z: length },
    material,
  };
}

/** Intervalles pleins de [from, to] une fois les ouvertures retirées. */
function solidIntervals(wall: PhysicalWall): [number, number][] {
  const sorted = [...wall.openings].sort((a, b) => a.from - b.from);
  const result: [number, number][] = [];
  let cursor = wall.from;
  for (const opening of sorted) {
    if (opening.from > cursor + EPSILON) result.push([cursor, opening.from]);
    cursor = Math.max(cursor, opening.to);
  }
  if (wall.to > cursor + EPSILON) result.push([cursor, wall.to]);
  return result;
}

/** Décor plein d'un mur : morceaux pleine hauteur, linteaux et allèges. */
export function wallStructure(wall: PhysicalWall): Box[] {
  const { axis, at, thickness, baseY, height, material } = wall;
  const boxes = solidIntervals(wall).map(([a, b]) =>
    boxAlong(axis, a, b, at, thickness, baseY, baseY + height, material),
  );
  for (const opening of wall.openings) {
    if (opening.top < height - EPSILON) {
      boxes.push(
        boxAlong(
          axis,
          opening.from,
          opening.to,
          at,
          thickness,
          baseY + opening.top,
          baseY + height,
          material,
        ),
      );
    }
    if (opening.bottom > EPSILON) {
      boxes.push(
        boxAlong(
          axis,
          opening.from,
          opening.to,
          at,
          thickness,
          baseY,
          baseY + opening.bottom,
          material,
        ),
      );
    }
  }
  return boxes;
}

/** Découpe une face trop large en panneaux égaux, ignore les faces trop étroites. */
function panelize(from: number, to: number): [number, number][] {
  const width = to - from;
  if (width < BUILDING_CONFIG.minFaceWidth - EPSILON) return [];
  const count = Math.ceil(width / BUILDING_CONFIG.maxFaceWidth - EPSILON);
  const step = width / count;
  return Array.from({ length: count }, (_, i) => [from + i * step, from + (i + 1) * step]);
}

/**
 * Faces peignables d'un mur, des deux côtés.
 * Le mur est découpé aux bords des ouvertures et aux limites de zones (`breaks`),
 * chaque morceau est attribué à la zone sondée juste devant lui, puis les morceaux
 * contigus de même zone sont fusionnés. Un morceau devant une ouverture ou sans zone
 * (dans l'épaisseur d'une cloison, derrière une gaine…) n'est pas peignable.
 */
export function wallFaces(
  wall: PhysicalWall,
  lookup: ZoneLookup,
  breaks: readonly number[],
): RawFace[] {
  const cuts = new Set<number>([wall.from, wall.to]);
  for (const opening of wall.openings) {
    cuts.add(opening.from);
    cuts.add(opening.to);
  }
  for (const cut of breaks) {
    if (cut > wall.from + EPSILON && cut < wall.to - EPSILON) cuts.add(cut);
  }
  const points = [...cuts].sort((a, b) => a - b);

  const faces: RawFace[] = [];
  for (const side of [-1, 1] as const) {
    const plane = wall.at + (side * wall.thickness) / 2;
    const probe = wall.at + side * (wall.thickness / 2 + PROBE);

    // Morceaux attribués, fusionnés tant qu'ils sont contigus et de même cible.
    const runs: { from: number; to: number; target: FaceTarget }[] = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i] ?? 0;
      const b = points[i + 1] ?? 0;
      if (b - a < EPSILON) continue;
      if (wall.openings.some((opening) => overlaps(a, b, opening))) continue;
      const mid = (a + b) / 2;
      const target = wall.axis === 'x' ? lookup(mid, probe) : lookup(probe, mid);
      if (target === null) continue;
      const last = runs.at(-1);
      if (
        last !== undefined &&
        Math.abs(last.to - a) < EPSILON &&
        sameTarget(last.target, target)
      ) {
        last.to = b;
      } else {
        runs.push({ from: a, to: b, target });
      }
    }

    for (const run of runs) {
      for (const [a, b] of panelize(run.from, run.to)) {
        faces.push({
          ...run.target,
          position: point(wall.axis, (a + b) / 2, wall.baseY + wall.height / 2, plane),
          yaw: yawFor(wall.axis, side),
          widthM: b - a,
          heightM: wall.height,
        });
      }
    }
  }
  return faces;
}

export type BoxSide = 'north' | 'south' | 'west' | 'east';

/** Faces extérieures d'un volume posé au sol (cheminée, cuve, gaine…). */
export function boxFaces(
  rect: Rect,
  baseY: number,
  height: number,
  target: FaceTarget,
  sides: readonly BoxSide[] = ['north', 'east', 'south', 'west'],
): RawFace[] {
  const y = baseY + height / 2;
  const faces: RawFace[] = [];
  for (const side of sides) {
    const alongX = side === 'north' || side === 'south';
    const [from, to] = alongX ? [rect.minX, rect.maxX] : [rect.minZ, rect.maxZ];
    for (const [a, b] of panelize(from, to)) {
      const mid = (a + b) / 2;
      const position: Vec3 =
        side === 'north'
          ? { x: mid, y, z: rect.minZ }
          : side === 'south'
            ? { x: mid, y, z: rect.maxZ }
            : side === 'west'
              ? { x: rect.minX, y, z: mid }
              : { x: rect.maxX, y, z: mid };
      const yaw =
        side === 'north'
          ? Math.PI
          : side === 'south'
            ? 0
            : side === 'west'
              ? -Math.PI / 2
              : Math.PI / 2;
      faces.push({ ...target, position, yaw, widthM: b - a, heightM: height });
    }
  }
  return faces;
}

/** Volume plein posé au sol, défini par son emprise. */
export function solidBox(rect: Rect, bottom: number, top: number, material: Box['material']): Box {
  return {
    center: {
      x: (rect.minX + rect.maxX) / 2,
      y: (bottom + top) / 2,
      z: (rect.minZ + rect.maxZ) / 2,
    },
    size: { x: rect.maxX - rect.minX, y: top - bottom, z: rect.maxZ - rect.minZ },
    material,
  };
}

export function rectContains(rect: Rect, x: number, z: number): boolean {
  return (
    x >= rect.minX - EPSILON &&
    x <= rect.maxX + EPSILON &&
    z >= rect.minZ - EPSILON &&
    z <= rect.maxZ + EPSILON
  );
}
