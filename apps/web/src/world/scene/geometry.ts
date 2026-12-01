import type { Box, Decor, Rect } from '@opengraffiti/shared';
import { BoxGeometry, type BufferGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEXTURE_METERS } from '../surfacePainters';

/** Fusionne des volumes en une seule géométrie : un seul appel de rendu pour tout un matériau. */
export function mergeBoxes(boxes: readonly Box[]): BufferGeometry | null {
  if (boxes.length === 0) return null;
  const parts = boxes.map((box) => {
    const geometry = new BoxGeometry(box.size.x, box.size.y, box.size.z);
    geometry.translate(box.center.x, box.center.y, box.center.z);
    return geometry;
  });
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged;
}

/** Regroupe les volumes par matériau. */
export function groupByMaterial(boxes: readonly Box[]): Map<Box['material'], Box[]> {
  const groups = new Map<Box['material'], Box[]>();
  for (const box of boxes) {
    const list = groups.get(box.material) ?? [];
    list.push(box);
    groups.set(box.material, list);
  }
  return groups;
}

/**
 * Plan d'un mur. Deux jeux d'UV : `uv` couvre la toile (0 → 1) pour la texture du graff,
 * `uv1` est à l'échelle du mur pour répéter la texture de surface tous les 2 m.
 */
export function wallPlane(width: number, height: number): PlaneGeometry {
  const geometry = new PlaneGeometry(width, height);
  const uv = geometry.getAttribute('uv');
  const scaled: number[] = [];
  for (let i = 0; i < uv.count; i++) {
    scaled.push((uv.getX(i) * width) / TEXTURE_METERS, (uv.getY(i) * height) / TEXTURE_METERS);
  }
  geometry.setAttribute('uv1', new Float32BufferAttribute(scaled, 2));
  return geometry;
}

const STEP_RISE = 0.175;

/** Marches d'une volée : montée de `maxZ` vers `minZ`, comme la rampe de déplacement. */
export function stairBoxes(stairs: Extract<Decor, { kind: 'stairs' }>): Box[] {
  const { bounds, baseY, rise } = stairs;
  const count = Math.max(1, Math.round(rise / STEP_RISE));
  const depth = (bounds.maxZ - bounds.minZ) / count;
  const width = bounds.maxX - bounds.minX;
  return Array.from({ length: count }, (_, i) => {
    const top = baseY + (rise * (i + 1)) / count;
    const zFar = bounds.maxZ - depth * i;
    return {
      center: { x: bounds.minX + width / 2, y: (baseY + top) / 2, z: zFar - depth / 2 },
      size: { x: width, y: top - baseY, z: depth },
      material: 'concrete' as const,
    };
  });
}

export function rectCenter(rect: Rect): { x: number; z: number } {
  return { x: (rect.minX + rect.maxX) / 2, z: (rect.minZ + rect.maxZ) / 2 };
}
