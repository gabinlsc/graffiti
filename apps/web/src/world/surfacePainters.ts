import type { SurfaceType } from '@opengraffiti/shared';

/**
 * Textures de surface générées dans le navigateur (aucun fichier à télécharger) :
 * béton, brique, plâtre, rideau métallique, carrelage, planches.
 * Chaque texture couvre 2 m × 2 m ; les UV des murs sont mis à l'échelle de leur taille.
 */
export const TEXTURE_METERS = 2;
export const SURFACE_TEXTURE_SIZE = 256;
const SIZE = SURFACE_TEXTURE_SIZE;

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

/** Dessine une surface sur un canevas de `SURFACE_TEXTURE_SIZE` pixels de côté. */
export const PAINTERS: Record<SurfaceType, (ctx: CanvasRenderingContext2D) => void> = {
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
