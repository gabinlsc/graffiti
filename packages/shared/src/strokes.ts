import { z } from 'zod';

/**
 * Modèle d'un trait de peinture. Rejouer la même liste de traits produit exactement
 * les mêmes pixels : c'est ce qui est sauvegardé, vérifié et re-rendu par le serveur.
 * Coordonnées en pixels de la toile, temps en millisecondes depuis le début du trait.
 */

export const TOOLS = ['spray', 'marker', 'brush', 'roller', 'eraser', 'fill', 'stencil'] as const;
export const toolSchema = z.enum(TOOLS);
export type Tool = z.infer<typeof toolSchema>;

/** Embout de bombe : finesse et forme de la dispersion. */
export const CAPS = ['fine', 'medium', 'wide', 'calligraphy'] as const;
export const capSchema = z.enum(CAPS);
export type Cap = z.infer<typeof capSchema>;

export const STROKE_LIMITS = {
  maxStrokes: 200_000,
  maxPointsPerStroke: 10_000,
  maxLayers: 8,
  maxSize: 512,
  /** Résolution des coordonnées : un quart de pixel. */
  coordinateSteps: 4,
} as const;

export interface StrokePoint {
  x: number;
  y: number;
  /** Pression du stylet, 0 → 1 (0,5 pour une souris). */
  p: number;
  /** Millisecondes depuis le premier point du trait. */
  t: number;
}

export interface StencilPlacement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Stroke {
  tool: Tool;
  /** Index du calque (0 = le plus bas). */
  layer: number;
  /** Graine du hasard du trait : dispersion, coulures, irrégularités. */
  seed: number;
  color: readonly [number, number, number];
  /** Diamètre en pixels. */
  size: number;
  opacity: number;
  cap: Cap;
  /** Tolérance du pot de peinture (0 → 255). */
  tolerance: number;
  stencil: StencilPlacement | null;
  points: StrokePoint[];
}

const byte = z.number().int().min(0).max(255);

/** Validation des traits reçus (après décodage) : bornes dures contre les abus. */
export const strokeSchema = z.object({
  tool: toolSchema,
  layer: z
    .number()
    .int()
    .min(0)
    .max(STROKE_LIMITS.maxLayers - 1),
  seed: z.number().int().min(0).max(0xffff_ffff),
  color: z.tuple([byte, byte, byte]),
  size: z.number().min(0.25).max(STROKE_LIMITS.maxSize),
  opacity: z.number().min(0).max(1),
  cap: capSchema,
  tolerance: byte,
  stencil: z
    .object({
      id: z.string().min(1).max(64),
      x: z.number(),
      y: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
    })
    .nullable(),
  points: z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        p: z.number().min(0).max(1),
        t: z.number().min(0),
      }),
    )
    .min(1)
    .max(STROKE_LIMITS.maxPointsPerStroke),
});

/** Couleur hexadécimale « #rrggbb » → triplet RGB. */
export function hexToRgb(hex: string): [number, number, number] {
  const digits = hex.startsWith('#') ? hex.slice(1) : hex;
  if (!/^[0-9a-f]{6}$/i.test(digits)) throw new RangeError(`Couleur invalide : ${hex}`);
  const value = parseInt(digits, 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

export function rgbToHex([r, g, b]: readonly [number, number, number]): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
