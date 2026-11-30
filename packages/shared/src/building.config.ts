/**
 * Paramètres de génération du bâtiment.
 * Toute modification change le bâtiment produit pour une même graine :
 * à ne faire qu'en connaissance de cause (voir docs/DECISIONS.md).
 * Toutes les longueurs sont en mètres, l'axe Y est vertical.
 */
export const BUILDING_CONFIG = {
  /** Numéro du bâtiment, utilisé dans les codes de mur (B1-…). */
  buildingNumber: 1,
  /** Identifiant d'URL et nom affiché du bâtiment. */
  slug: 'vertigo',
  name: 'La Friche Vertigo',
  /** Index du niveau le plus bas (sous-sol). */
  lowestFloorIndex: -1,
  /** Nombre d'étages courants au-dessus du rez-de-chaussée. Le toit est l'index suivant. */
  upperFloorCount: 12,
  /** Densité de pixels des toiles. */
  pxPerMeter: 256,
  /** Résolution maximale d'une toile, par dimension. */
  maxCanvasPx: 4096,

  /** Emprise au sol, centrée sur l'origine. */
  footprint: { width: 48, depth: 24 },
  /** Hauteur d'un niveau (dalle à dalle) et épaisseur des dalles. */
  floorHeight: 3.5,
  slabThickness: 0.3,
  /** Hauteur libre des murs d'un étage. */
  wallHeight: 3.2,
  exteriorWallThickness: 0.3,
  interiorWallThickness: 0.2,
  /** Demi-largeur libre du couloir central (axe X). */
  corridorHalfWidth: 1.5,
  /** Largeur libre de la cage d'escalier, côté ouest de la bande nord. */
  stairwellWidth: 6,

  /** Salles par étage courant, et largeur minimale d'une salle. */
  roomsPerFloor: { min: 6, max: 10 },
  basementRooms: { min: 4, max: 6 },
  minRoomWidth: 4.5,

  door: { width: 1, height: 2.2 },
  window: { width: 1.6, sill: 0.9, top: 2.4 },

  /** Largeurs limites d'une toile : plus étroit est ignoré, plus large est découpé en panneaux. */
  minFaceWidth: 1,
  maxFaceWidth: 14,

  roof: {
    parapetHeight: 1.2,
    stairHouseHeight: 3,
    chimneyCount: 3,
    chimneySize: 1.2,
    chimneyHeight: 2,
    waterTank: { size: 4, height: 3, legHeight: 4 },
  },
} as const;

/** Index du toit : le niveau au-dessus du dernier étage courant. */
export const ROOF_FLOOR_INDEX = BUILDING_CONFIG.upperFloorCount + 1;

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

/** Code d'un niveau dans les codes de mur : FS1 pour le sous-sol, F00…F13 sinon. */
export function floorCode(index: number): string {
  if (!Number.isInteger(index)) {
    throw new RangeError(`Index d'étage invalide : ${index}`);
  }
  return index < 0 ? `FS${-index}` : `F${String(index).padStart(2, '0')}`;
}

/** Nom affiché d'un niveau. */
export function floorName(index: number): string {
  if (index === ROOF_FLOOR_INDEX) return 'Toit';
  if (index < 0) return index === -1 ? 'Sous-sol' : `Sous-sol ${-index}`;
  if (index === 0) return 'Rez-de-chaussée';
  return index === 1 ? '1er étage' : `${index}e étage`;
}

/** Format des codes de mur lisibles : B1-F07-Z03-W12. */
export const WALL_CODE_PATTERN = /^B\d+-F(S\d|\d{2})-Z\d{2}-W\d{2,3}$/;
