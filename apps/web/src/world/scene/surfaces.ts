import type { Box, SurfaceType } from '@opengraffiti/shared';
import { CanvasTexture, Color, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';

/**
 * Textures de surface générées dans le navigateur (aucun fichier à télécharger) :
 * béton, brique, plâtre, rideau métallique, carrelage, planches.
 * Chaque texture couvre 2 m × 2 m ; les UV des murs sont mis à l'échelle de leur taille.
 */
export const TEXTURE_METERS = 2;
const SIZE = 256;

/** Générateur pseudo-aléatoire local, pour des textures identiques à chaque chargement. */
function noise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

function speckle(
  ctx: CanvasRenderingContext2D,
  base: string,
  amount: number,
  spread: number,
  seed: number,
): void {
  const rand = noise(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < amount; i++) {
    const shade = Math.floor(rand() * spread * 2 - spread);
    ctx.fillStyle =
      shade >= 0
        ? `rgba(255,255,255,${String(shade / 255)})`
        : `rgba(0,0,0,${String(-shade / 255)})`;
    ctx.fillRect(rand() * SIZE, rand() * SIZE, 1 + rand() * 2, 1 + rand() * 2);
  }
}

const PAINTERS: Record<SurfaceType, (ctx: CanvasRenderingContext2D) => void> = {
  CONCRETE: (ctx) => {
    speckle(ctx, '#6b6b6e', 9000, 40, 1);
    // Joints de banche.
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, SIZE, SIZE);
  },
  BRICK: (ctx) => {
    speckle(ctx, '#5a5652', 2000, 20, 2);
    const rand = noise(3);
    const rows = 16;
    const h = SIZE / rows;
    for (let row = 0; row < rows; row++) {
      const offset = row % 2 === 0 ? 0 : h * 1.5;
      for (let x = -offset; x < SIZE; x += h * 3) {
        const r = 120 + Math.floor(rand() * 40);
        ctx.fillStyle = `rgb(${String(r)},${String(55 + Math.floor(rand() * 20))},${String(40 + Math.floor(rand() * 15))})`;
        ctx.fillRect(x + 1, row * h + 1, h * 3 - 2, h - 2);
      }
    }
  },
  PLASTER: (ctx) => {
    speckle(ctx, '#9a968c', 6000, 18, 4);
    const rand = noise(5);
    ctx.strokeStyle = 'rgba(40,35,30,0.35)';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      let x = rand() * SIZE;
      let y = rand() * SIZE;
      ctx.moveTo(x, y);
      for (let j = 0; j < 8; j++) {
        x += rand() * 30 - 15;
        y += rand() * 30 - 5;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  },
  METAL_SHUTTER: (ctx) => {
    speckle(ctx, '#4d5357', 3000, 25, 6);
    for (let y = 0; y < SIZE; y += 16) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, y, SIZE, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, y + 13, SIZE, 3);
    }
  },
  TILE: (ctx) => {
    speckle(ctx, '#b9b6ad', 2500, 15, 7);
    ctx.strokeStyle = 'rgba(60,60,60,0.6)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= SIZE; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, SIZE);
      ctx.moveTo(0, i);
      ctx.lineTo(SIZE, i);
      ctx.stroke();
    }
  },
  WOOD_BOARD: (ctx) => {
    const rand = noise(8);
    for (let x = 0; x < SIZE; x += 32) {
      const tone = 90 + Math.floor(rand() * 30);
      ctx.fillStyle = `rgb(${String(tone)},${String(tone - 25)},${String(tone - 50)})`;
      ctx.fillRect(x, 0, 32, SIZE);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(x + 30, 0, 2, SIZE);
    }
  },
};

const dataUrls = new Map<SurfaceType, string>();

/** Image de la surface (2 m × 2 m), pour le fond de l'éditeur. */
export function surfaceDataUrl(surface: SurfaceType): string {
  let url = dataUrls.get(surface);
  if (url === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return '';
    PAINTERS[surface](ctx);
    url = canvas.toDataURL('image/png');
    dataUrls.set(surface, url);
  }
  return url;
}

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
