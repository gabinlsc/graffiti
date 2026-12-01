import { z } from 'zod';
import { lockTokenSchema } from './locks.js';

/** Re-rendu serveur : au-delà, la publication échoue proprement (le verrou reste valide). */
export const PUBLISH_RENDER_TIMEOUT_MS = 20_000;

/** Tailles des images produites à la publication (plus grand côté, en pixels). */
export const GRAFF_IMAGE_SIZES = { thumb: 256, medium: 1024 } as const;

export const TAGS_MAX = 5;

const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Un tag fait au moins 2 caractères.')
  .max(24, 'Un tag fait au plus 24 caractères.')
  .regex(/^[\p{L}\p{N}_-]+$/u, 'Lettres, chiffres, « _ » et « - » uniquement dans les tags.');

/** Publication du dernier brouillon enregistré. */
export const publishBodySchema = z.object({
  token: lockTokenSchema,
  version: z.number().int().positive(),
  title: z
    .string()
    .trim()
    .max(60, 'Le titre fait au plus 60 caractères.')
    .transform((v) => (v === '' ? null : v))
    .nullable(),
  description: z
    .string()
    .trim()
    .max(280, 'La description fait au plus 280 caractères.')
    .transform((v) => (v === '' ? null : v))
    .nullable(),
  tags: z
    .array(tagSchema)
    .max(TAGS_MAX, `${String(TAGS_MAX)} tags au plus.`)
    .transform((tags) => [...new Set(tags)]),
});
export type PublishBody = z.input<typeof publishBodySchema>;

export const graffVersionSchema = z.object({
  id: z.string(),
  wallCode: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  author: z.object({ pseudo: z.string() }),
  likeCount: z.number().int(),
  hidden: z.boolean(),
  publishedAt: z.iso.datetime(),
  textures: z.object({ thumb: z.string(), medium: z.string(), full: z.string() }).nullable(),
  /** Version affichée actuellement sur le mur. */
  current: z.boolean(),
});
export type GraffVersionDto = z.infer<typeof graffVersionSchema>;

export const publishResponseSchema = z.object({ version: graffVersionSchema });
export const versionsResponseSchema = z.object({ versions: z.array(graffVersionSchema) });
