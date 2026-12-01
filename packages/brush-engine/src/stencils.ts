/**
 * Masques de pochoir : 255 = trou (la peinture passe), 0 = plein.
 * Les formes de la bibliothèque sont calculées, aucune image n'est embarquée.
 */
export interface StencilMask {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

const SIZE = 256;

function fromPredicate(inside: (u: number, v: number) => boolean): StencilMask {
  const data = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      // Coordonnées normalisées du centre du pixel, entre -1 et 1.
      const u = ((x + 0.5) / SIZE) * 2 - 1;
      const v = ((y + 0.5) / SIZE) * 2 - 1;
      data[y * SIZE + x] = inside(u, v) ? 255 : 0;
    }
  }
  return { width: SIZE, height: SIZE, data };
}

/** Point dans un polygone (règle pair-impair). */
function inPolygon(u: number, v: number, polygon: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i] ?? [0, 0];
    const [xj, yj] = polygon[j] ?? [0, 0];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Étoile à 5 branches, sommets précalculés (arithmétique pure). */
const STAR: [number, number][] = [
  [0, -0.95],
  [0.2245, -0.309],
  [0.9035, -0.2936],
  [0.3633, 0.118],
  [0.5584, 0.7686],
  [0, 0.38],
  [-0.5584, 0.7686],
  [-0.3633, 0.118],
  [-0.9035, -0.2936],
  [-0.2245, -0.309],
];

const ARROW: [number, number][] = [
  [-0.9, -0.25],
  [0.25, -0.25],
  [0.25, -0.65],
  [0.95, 0],
  [0.25, 0.65],
  [0.25, 0.25],
  [-0.9, 0.25],
];

const LIGHTNING: [number, number][] = [
  [0.15, -0.95],
  [-0.55, 0.1],
  [-0.05, 0.1],
  [-0.25, 0.95],
  [0.55, -0.15],
  [0.05, -0.15],
];

/** Bibliothèque de formes proposées dans l'éditeur. */
export const BUILTIN_STENCILS: Readonly<Record<string, () => StencilMask>> = {
  cercle: () => fromPredicate((u, v) => u * u + v * v <= 0.9),
  anneau: () =>
    fromPredicate((u, v) => {
      const d = u * u + v * v;
      return d <= 0.9 && d >= 0.45;
    }),
  etoile: () => fromPredicate((u, v) => inPolygon(u, v, STAR)),
  fleche: () => fromPredicate((u, v) => inPolygon(u, v, ARROW)),
  eclair: () => fromPredicate((u, v) => inPolygon(u, v, LIGHTNING)),
  coeur: () =>
    fromPredicate((u, v) => {
      // Courbe du cœur (x² + y² − 1)³ − x²·y³ ≤ 0, retournée et mise à l'échelle.
      const x = u * 1.25;
      const y = -v * 1.25 + 0.2;
      const a = x * x + y * y - 1;
      return a * a * a - x * x * y * y * y <= 0;
    }),
  damier: () =>
    fromPredicate((u, v) => (Math.floor((u + 1) * 4) + Math.floor((v + 1) * 4)) % 2 === 0),
};

/** Masque d'un pochoir importé (forme perso), déjà converti en niveaux de gris. */
export function maskFromAlpha(width: number, height: number, alpha: Uint8Array): StencilMask {
  if (alpha.length !== width * height) throw new RangeError('Taille du masque incohérente.');
  return { width, height, data: alpha };
}

/** Valeur du masque (0 → 1) au point relatif (u, v) ∈ [0, 1[², au plus proche voisin. */
export function sampleMask(mask: StencilMask, u: number, v: number): number {
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return 0;
  const x = Math.floor(u * mask.width);
  const y = Math.floor(v * mask.height);
  return (mask.data[y * mask.width + x] ?? 0) / 255;
}
