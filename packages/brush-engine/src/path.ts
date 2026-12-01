import type { StrokePoint } from '@opengraffiti/shared';

export interface Dab {
  x: number;
  y: number;
  /** Pression interpolée, 0 → 1. */
  p: number;
  /** Vitesse du geste à cet endroit, en pixels par milliseconde. */
  speed: number;
  /** Direction du déplacement (vecteur unitaire), utile au rouleau. */
  dx: number;
  dy: number;
}

/**
 * Parcourt la ligne brisée des points à pas régulier et appelle `visit` à chaque dab.
 * Un trait d'un seul point produit un seul dab.
 */
export function walkPath(
  points: readonly StrokePoint[],
  spacing: number,
  visit: (dab: Dab) => void,
): void {
  const first = points[0];
  if (first === undefined) return;
  const step = Math.max(0.25, spacing);
  if (points.length === 1) {
    visit({ x: first.x, y: first.y, p: first.p, speed: 0, dx: 1, dy: 0 });
    return;
  }
  // Distance restante avant le prochain dab, reportée d'un segment à l'autre.
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a === undefined || b === undefined) continue;
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const length = Math.sqrt(vx * vx + vy * vy);
    if (length === 0) continue;
    const dx = vx / length;
    const dy = vy / length;
    const speed = length / Math.max(1, b.t - a.t);
    let d = carry;
    while (d <= length) {
      const f = d / length;
      visit({ x: a.x + vx * f, y: a.y + vy * f, p: a.p + (b.p - a.p) * f, speed, dx, dy });
      d += step;
    }
    carry = d - length;
  }
}

/**
 * Stabilisateur (0 = aucun, 10 = très fort) : moyenne glissante pondérée, qui tire chaque
 * point vers les précédents. Appliqué à la saisie, avant enregistrement du trait.
 */
export function smoothPoints(points: readonly StrokePoint[], level: number): StrokePoint[] {
  const strength = Math.min(10, Math.max(0, level)) / 10;
  if (strength === 0 || points.length < 3) return points.map((p) => ({ ...p }));
  const keep = 1 - strength * 0.85;
  const result: StrokePoint[] = [];
  let sx = points[0]?.x ?? 0;
  let sy = points[0]?.y ?? 0;
  for (const point of points) {
    sx = sx + (point.x - sx) * keep;
    sy = sy + (point.y - sy) * keep;
    result.push({ ...point, x: sx, y: sy });
  }
  // Le trait se termine là où l'utilisateur a levé le stylet.
  const last = points.at(-1);
  if (last !== undefined) result.push({ ...last, t: last.t + 1 });
  return result;
}

export type ShapeKind = 'line' | 'rect' | 'ellipse';

/**
 * Points d'une forme géométrique entre deux coins (ou extrémités), parcourue à vitesse
 * constante. Le trait obtenu se rend comme n'importe quel autre (bombé ou net selon l'outil).
 */
export function shapePoints(
  kind: ShapeKind,
  from: { x: number; y: number },
  to: { x: number; y: number },
  pressure = 0.5,
): StrokePoint[] {
  const corners: { x: number; y: number }[] = [];
  if (kind === 'line') {
    corners.push(from, to);
  } else if (kind === 'rect') {
    corners.push(from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }, from);
  } else {
    const cx = (from.x + to.x) / 2;
    const cy = (from.y + to.y) / 2;
    const rx = Math.abs(to.x - from.x) / 2;
    const ry = Math.abs(to.y - from.y) / 2;
    // Ellipse approchée par 64 segments, cosinus et sinus calculés par rotation
    // successive (arithmétique simple, résultat identique partout).
    const segments = 64;
    const c = 0.9951847266721969; // cos(2π/64)
    const s = 0.0980171403295606; // sin(2π/64)
    let ux = 1;
    let uy = 0;
    for (let i = 0; i <= segments; i++) {
      corners.push({ x: cx + rx * ux, y: cy + ry * uy });
      const nx = ux * c - uy * s;
      uy = ux * s + uy * c;
      ux = nx;
    }
  }
  // Vitesse moyenne constante : 1 pixel par milliseconde.
  let t = 0;
  return corners.map((point, i) => {
    const prev = corners[i - 1];
    if (prev !== undefined) t += Math.sqrt((point.x - prev.x) ** 2 + (point.y - prev.y) ** 2);
    return { x: point.x, y: point.y, p: pressure, t: Math.round(t) };
  });
}
