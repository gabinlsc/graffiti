import { z } from 'zod';
import { lockTokenSchema } from './locks.js';
import { STROKE_LIMITS } from './strokes.js';

/** Modes de fusion des calques (mêmes valeurs que le moteur de pinceaux). */
export const LAYER_BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay'] as const;

export const layerMetaSchema = z.object({
  slot: z
    .number()
    .int()
    .min(0)
    .max(STROKE_LIMITS.maxLayers - 1),
  name: z.string().trim().min(1).max(30),
  visible: z.boolean(),
  locked: z.boolean(),
  opacity: z.number().min(0).max(1),
  blend: z.enum(LAYER_BLEND_MODES),
  sketch: z.boolean(),
});
export type LayerMetaDto = z.infer<typeof layerMetaSchema>;

export const layersSchema = z
  .array(layerMetaSchema)
  .min(1)
  .max(STROKE_LIMITS.maxLayers)
  .refine(
    (layers) => new Set(layers.map((l) => l.slot)).size === layers.length,
    'Calques en double.',
  );

/** Rythme de sauvegarde (§7.7). */
export const DRAFT_TIMING = {
  autosaveMs: 10_000,
  snapshotMs: 120_000,
} as const;

/** Tailles maximales des requêtes de brouillon. */
export const DRAFT_LIMITS = {
  deltaBytes: 2 * 1024 * 1024,
  snapshotBytes: 12 * 1024 * 1024,
} as const;

const base64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Données encodées invalides.');

/**
 * Sauvegarde par delta : on garde les `keep` premiers traits déjà enregistrés (moins si
 * l'utilisateur a annulé depuis), puis on ajoute les traits encodés dans `strokes`.
 */
export const draftDeltaBodySchema = z.object({
  token: lockTokenSchema,
  version: z.number().int().positive(),
  keep: z.number().int().min(0).max(STROKE_LIMITS.maxStrokes),
  strokes: base64,
  layers: layersSchema,
});
export type DraftDeltaBody = z.infer<typeof draftDeltaBodySchema>;

export const draftSnapshotBodySchema = z.object({
  token: lockTokenSchema,
  version: z.number().int().positive(),
  /** Nombre de traits du calque au moment de l'instantané. */
  slotStrokeCount: z.number().int().min(0).max(STROKE_LIMITS.maxStrokes),
  /** Pixels RGBA du calque compressés en deflate (sans perte). */
  data: base64,
});

export const draftSnapshotInfoSchema = z.object({
  slot: z.number().int(),
  slotStrokeCount: z.number().int(),
});

export const draftSchema = z.object({
  id: z.string(),
  wallCode: z.string(),
  status: z.enum(['ACTIVE', 'ABANDONED']),
  lockVersion: z.number().int(),
  strokeCount: z.number().int(),
  layers: layersSchema,
  snapshots: z.array(draftSnapshotInfoSchema),
  updatedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
});
export type DraftDto = z.infer<typeof draftSchema>;

export const draftResponseSchema = z.object({ draft: draftSchema.nullable() });

export const draftSavedSchema = z.object({
  strokeCount: z.number().int(),
  updatedAt: z.iso.datetime(),
});
export type DraftSaved = z.infer<typeof draftSavedSchema>;

export const myDraftsResponseSchema = z.object({
  drafts: z.array(
    draftSchema.extend({
      floorIndex: z.number().int(),
      canvasW: z.number().int(),
      canvasH: z.number().int(),
    }),
  ),
});
export type MyDraft = z.infer<typeof myDraftsResponseSchema>['drafts'][number];
