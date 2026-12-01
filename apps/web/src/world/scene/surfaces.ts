import type { Box, SurfaceType } from '@opengraffiti/shared';
import { CanvasTexture, Color, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import { PAINTERS, SURFACE_TEXTURE_SIZE as SIZE } from '../surfacePainters';

function makeTexture(surface: SurfaceType): CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return null;
  PAINTERS[surface](ctx);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  // Lit le second jeu d'UV des murs, mis à l'échelle de leur taille réelle.
  texture.channel = 1;
  return texture;
}

/**
 * Matériaux partagés par tous les murs d'un même type de surface : une seule texture
 * et un seul matériau par type pour toute la scène, quel que soit le nombre de murs.
 */
const surfaceMaterials = new Map<SurfaceType, MeshStandardMaterial>();

export function surfaceMaterial(surface: SurfaceType): MeshStandardMaterial {
  let material = surfaceMaterials.get(surface);
  if (material === undefined) {
    material = new MeshStandardMaterial({
      map: makeTexture(surface),
      roughness: surface === 'METAL_SHUTTER' || surface === 'TILE' ? 0.55 : 0.95,
      metalness: surface === 'METAL_SHUTTER' ? 0.35 : 0,
    });
    surfaceMaterials.set(surface, material);
  }
  return material;
}

const STRUCTURE_COLORS: Record<Box['material'], string> = {
  concrete: '#56575a',
  brick: '#5b3a30',
  plaster: '#77746c',
  metal: '#3d4347',
  slab: '#3a3a3d',
};

const structureMaterials = new Map<Box['material'], MeshStandardMaterial>();

/** Matériau du décor plein (tranches de murs, linteaux, dalles…). */
export function structureMaterial(material: Box['material']): MeshStandardMaterial {
  let mat = structureMaterials.get(material);
  if (mat === undefined) {
    mat = new MeshStandardMaterial({
      color: new Color(STRUCTURE_COLORS[material]),
      roughness: 0.95,
      metalness: material === 'metal' ? 0.4 : 0,
    });
    structureMaterials.set(material, mat);
  }
  return mat;
}
