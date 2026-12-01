/** Conversions TSV (teinte, saturation, valeur) ↔ RGB pour le sélecteur libre. */
export interface Hsv {
  /** 0 → 360 */
  h: number;
  /** 0 → 1 */
  s: number;
  /** 0 → 1 */
  v: number;
}

export function hsvToRgb({ h, s, v }: Hsv): [number, number, number] {
  const c = v * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const [r1, g1, b1] =
    hh < 1
      ? [c, x, 0]
      : hh < 2
        ? [x, c, 0]
        : hh < 3
          ? [0, c, x]
          : hh < 4
            ? [0, x, c]
            : hh < 5
              ? [x, 0, c]
              : [c, 0, x];
  const m = v - c;
  return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
}

export function rgbToHsv([r, g, b]: readonly [number, number, number]): Hsv {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  return { h: (h + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

/** Ajoute une couleur en tête des récentes (sans doublon, 12 au plus). */
export function pushRecent(recent: readonly string[], hex: string, max = 12): string[] {
  const normalized = hex.toLowerCase();
  return [normalized, ...recent.filter((c) => c !== normalized)].slice(0, max);
}
