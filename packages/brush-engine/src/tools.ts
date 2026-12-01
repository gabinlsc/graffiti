import type { Cap, Stroke } from '@opengraffiti/shared';
import { applyCoverage } from './composite.js';
import { roundDab, rollerDab } from './dabs.js';
import { walkPath } from './path.js';
import { Coverage, type Raster } from './raster.js';
import { StrokeRandom } from './random.js';
import { type StencilMask, sampleMask } from './stencils.js';

/** Dispersion de la bombe selon l'embout : écart-type relatif et taille des gouttelettes. */
const CAP_SPREAD: Record<Cap, { sigma: number; dot: number }> = {
  fine: { sigma: 0.2, dot: 1 },
  medium: { sigma: 0.28, dot: 1 },
  wide: { sigma: 0.4, dot: 2 },
  calligraphy: { sigma: 0.42, dot: 1 },
};

/** Arrêt du geste au-delà duquel la peinture coule. */
export const DRIP_DWELL_MS = 400;
/** Longueur maximale d'une coulure, en diamètres de bombe. */
const DRIP_MAX_SIZES = 12;
const HALF_SQRT2 = 0.7071067811865476;

function bounds(stroke: Stroke): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stroke.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Rectangle englobant du trait, avec la marge propre à l'outil. */
function coverageFor(raster: Raster, stroke: Stroke, margin: number, extraBelow = 0): Coverage {
  const b = bounds(stroke);
  return Coverage.around(
    raster,
    b.minX - margin,
    b.minY - margin,
    b.maxX + margin,
    b.maxY + margin + extraBelow,
  );
}

/**
 * Bombe : nuage de gouttelettes à dispersion quasi gaussienne. Un geste lent charge
 * davantage la peinture ; rester immobile plus de 400 ms fait couler.
 * En mode pochoir, seules les zones ouvertes du masque reçoivent de la peinture.
 */
export function renderSpray(raster: Raster, stroke: Stroke, stencil: StencilMask | null): void {
  const rand = new StrokeRandom(stroke.seed);
  const spread = CAP_SPREAD[stroke.cap];
  const sigma = Math.max(0.5, stroke.size * spread.sigma);
  const calligraphy = stroke.cap === 'calligraphy';
  const dripsAllowed = stencil === null;
  const coverage = coverageFor(
    raster,
    stroke,
    sigma * 4 + spread.dot,
    dripsAllowed ? stroke.size * DRIP_MAX_SIZES : 0,
  );
  const base = Math.min(400, Math.max(6, stroke.size * 1.5));

  walkPath(stroke.points, Math.max(1, stroke.size * 0.25), (dab) => {
    const pressure = 0.3 + 0.7 * dab.p;
    // Lent = plus chargé, rapide = plus léger.
    const speedFactor = Math.min(3, Math.max(0.35, 0.6 / (dab.speed + 0.2)));
    const count = Math.round(base * pressure * speedFactor);
    for (let i = 0; i < count; i++) {
      let ox = rand.gaussian() * sigma;
      let oy = rand.gaussian() * sigma;
      if (calligraphy) {
        // Embout plat : ellipse étirée, inclinée à 45°.
        const a = ox;
        const b = oy * 0.28;
        ox = (a - b) * HALF_SQRT2;
        oy = (a + b) * HALF_SQRT2;
      }
      const px = dab.x + ox;
      const py = dab.y + oy;
      let alpha = 0.16 + 0.24 * rand.next();
      if (stencil !== null && stroke.stencil !== null) {
        alpha *= sampleMask(
          stencil,
          (px - stroke.stencil.x) / stroke.stencil.width,
          (py - stroke.stencil.y) / stroke.stencil.height,
        );
        if (alpha <= 0) continue;
      }
      const x = Math.floor(px);
      const y = Math.floor(py);
      for (let dy = 0; dy < spread.dot; dy++) {
        for (let dx = 0; dx < spread.dot; dx++) coverage.accumulate(x + dx, y + dy, alpha);
      }
    }
  });

  if (dripsAllowed) renderDrips(coverage, stroke, rand);
  applyCoverage(raster, coverage, stroke.color, stroke.opacity, 'paint');
}

/** Coulures : là où le geste s'est arrêté, la peinture en excès descend le long du mur. */
function renderDrips(coverage: Coverage, stroke: Stroke, rand: StrokeRandom): void {
  const still = stroke.size * 0.3;
  for (let i = 1; i < stroke.points.length; i++) {
    const a = stroke.points[i - 1];
    const b = stroke.points[i];
    if (a === undefined || b === undefined) continue;
    const dwell = b.t - a.t;
    const moved = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
    if (dwell < DRIP_DWELL_MS || moved > still) continue;
    const intensity = Math.min(4, dwell / DRIP_DWELL_MS);
    const drips = 1 + Math.floor(rand.next() * 2);
    for (let d = 0; d < drips; d++) {
      let x = b.x + rand.gaussian() * stroke.size * 0.15;
      const length = Math.min(
        stroke.size * DRIP_MAX_SIZES,
        stroke.size * (1 + rand.next() * 2) * intensity,
      );
      const width = Math.max(1, stroke.size * 0.07 * (0.6 + rand.next() * 0.6));
      for (let s = 0; s <= length; s += 0.5) {
        const t = s / Math.max(1, length);
        x += (rand.next() - 0.5) * 0.12;
        roundDab(coverage, x, b.y + s, (width * (1 - 0.45 * t)) / 2, 0.6, 0.9);
      }
      // Goutte au bout de la coulure.
      roundDab(coverage, x, b.y + length, width * 0.65, 0.5, 0.95);
    }
  }
}

interface SolidProfile {
  spacing: number;
  radius: (pressure: number, rand: StrokeRandom) => number;
  hardness: number;
  strength: (pressure: number) => number;
}

const SOLID: Record<'marker' | 'brush' | 'eraser', SolidProfile> = {
  // Marqueur : trait plein à bords légèrement irréguliers, opacité forte.
  marker: {
    spacing: 0.12,
    radius: (p, rand) => 0.5 * (0.8 + 0.2 * p) * (1 + (rand.next() - 0.5) * 0.12),
    hardness: 0.85,
    strength: () => 0.97,
  },
  // Pinceau : trait lissé, largeur et opacité suivent la pression.
  brush: {
    spacing: 0.1,
    radius: (p) => 0.5 * (0.4 + 0.6 * p),
    hardness: 0.3,
    strength: (p) => 0.35 + 0.65 * p,
  },
  eraser: {
    spacing: 0.12,
    radius: () => 0.5,
    hardness: 0.7,
    strength: () => 1,
  },
};

/** Marqueur, pinceau et gomme : dabs ronds le long du trait. */
export function renderSolid(
  raster: Raster,
  stroke: Stroke,
  kind: 'marker' | 'brush' | 'eraser',
): void {
  const profile = SOLID[kind];
  const rand = new StrokeRandom(stroke.seed);
  const coverage = coverageFor(raster, stroke, stroke.size);
  walkPath(stroke.points, Math.max(0.5, stroke.size * profile.spacing), (dab) => {
    roundDab(
      coverage,
      dab.x,
      dab.y,
      stroke.size * profile.radius(dab.p, rand),
      profile.hardness,
      profile.strength(dab.p),
    );
  });
  applyCoverage(
    raster,
    coverage,
    stroke.color,
    stroke.opacity,
    kind === 'eraser' ? 'erase' : 'paint',
  );
}

/** Rouleau : large bande semi-opaque, idéale pour les fonds. */
export function renderRoller(raster: Raster, stroke: Stroke): void {
  const rand = new StrokeRandom(stroke.seed);
  const coverage = coverageFor(raster, stroke, stroke.size);
  const spacing = Math.max(0.5, stroke.size * 0.1);
  walkPath(stroke.points, spacing, (dab) => {
    rollerDab(coverage, dab.x, dab.y, stroke.size / 2, spacing, dab.dx, dab.dy, 0.62, () =>
      rand.next(),
    );
  });
  applyCoverage(raster, coverage, stroke.color, stroke.opacity, 'paint');
}

/**
 * Pot de peinture : remplit la zone contiguë de couleur proche du point cliqué
 * (écart maximal par canal ≤ tolérance), sur le calque courant uniquement.
 */
export function renderFill(raster: Raster, stroke: Stroke): void {
  const start = stroke.points[0];
  if (start === undefined) return;
  const sx = Math.floor(start.x);
  const sy = Math.floor(start.y);
  const { width, height, data } = raster;
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return;

  const origin = (sy * width + sx) * 4;
  const target = [
    data[origin] ?? 0,
    data[origin + 1] ?? 0,
    data[origin + 2] ?? 0,
    data[origin + 3] ?? 0,
  ];
  const tolerance = stroke.tolerance;
  const matches = (pixel: number) => {
    const i = pixel * 4;
    for (let c = 0; c < 4; c++) {
      if (Math.abs((data[i + c] ?? 0) - (target[c] ?? 0)) > tolerance) return false;
    }
    return true;
  };

  // Remplissage par lignes : on décide de toute la zone avant de peindre.
  const filled = new Uint8Array(width * height);
  const stack: number[] = [sy * width + sx];
  let minX = sx;
  let maxX = sx;
  let minY = sy;
  let maxY = sy;
  while (stack.length > 0) {
    const pixel = stack.pop() ?? 0;
    if (filled[pixel] === 1 || !matches(pixel)) continue;
    const y = Math.floor(pixel / width);
    let left = pixel % width;
    let right = left;
    while (left > 0 && filled[y * width + left - 1] !== 1 && matches(y * width + left - 1)) left--;
    while (
      right < width - 1 &&
      filled[y * width + right + 1] !== 1 &&
      matches(y * width + right + 1)
    )
      right++;
    for (let x = left; x <= right; x++) {
      filled[y * width + x] = 1;
      if (y > 0) stack.push((y - 1) * width + x);
      if (y < height - 1) stack.push((y + 1) * width + x);
    }
    if (left < minX) minX = left;
    if (right > maxX) maxX = right;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const coverage = new Coverage(minX, minY, maxX - minX + 1, maxY - minY + 1);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (filled[y * width + x] === 1) coverage.max(x, y, 1);
    }
  }
  applyCoverage(raster, coverage, stroke.color, stroke.opacity, 'paint');
}
