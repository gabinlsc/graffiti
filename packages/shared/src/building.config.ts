/**
 * Paramètres de génération du bâtiment.
 * Toute modification change le bâtiment produit pour une même graine :
 * à ne faire qu'en connaissance de cause (voir docs/DECISIONS.md).
 */
export const BUILDING_CONFIG = {
  /** Index du niveau le plus bas (sous-sol). */
  lowestFloorIndex: -1,
  /** Nombre d'étages courants au-dessus du rez-de-chaussée. */
  upperFloorCount: 12,
  /** Densité de pixels des toiles. */
  pxPerMeter: 256,
  /** Résolution maximale d'une toile, par dimension. */
  maxCanvasPx: 4096,
  /** Nombre de salles par étage courant. */
  roomsPerFloor: { min: 6, max: 10 },
} as const;

/**
 * Calcule la résolution de toile d'un mur à partir de sa dimension en mètres.
 * Toujours au moins 1 px, jamais au-delà du plafond.
 */
export function canvasSizeFromMeters(meters: number): number {
  if (!Number.isFinite(meters) || meters <= 0) {
    throw new RangeError(`Dimension de mur invalide : ${meters}`);
  }
  const px = Math.round(meters * BUILDING_CONFIG.pxPerMeter);
  return Math.min(Math.max(px, 1), BUILDING_CONFIG.maxCanvasPx);
}
