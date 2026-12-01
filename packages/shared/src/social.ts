import { z } from 'zod';
import { layerMetaSchema } from './drafts.js';
import { graffVersionSchema } from './publish.js';

export const likeResponseSchema = z.object({
  liked: z.boolean(),
  likeCount: z.number().int().nonnegative(),
});
export type LikeResponse = z.infer<typeof likeResponseSchema>;

/** `GET /graffs/:id` : une version, sa place dans le bâtiment et l'avis du visiteur. */
export const graffDetailSchema = graffVersionSchema.extend({
  floorIndex: z.number().int(),
  canvasW: z.number().int(),
  canvasH: z.number().int(),
  likedByMe: z.boolean(),
  /** Calques publiés, pour rejouer le time-lapse ; absent sur les très anciennes versions. */
  layers: z.array(layerMetaSchema).nullable(),
});
export type GraffDetail = z.infer<typeof graffDetailSchema>;

/** Un graff dans une liste (exploration, profil). */
export const graffCardSchema = z.object({
  id: z.string(),
  wallCode: z.string(),
  floorIndex: z.number().int(),
  title: z.string().nullable(),
  author: z.object({ pseudo: z.string() }),
  likeCount: z.number().int(),
  publishedAt: z.iso.datetime(),
  thumb: z.string(),
  medium: z.string(),
});
export type GraffCard = z.infer<typeof graffCardSchema>;

export const graffListSchema = z.object({ graffs: z.array(graffCardSchema) });

export const randomWallSchema = z
  .object({ wallCode: z.string(), floorIndex: z.number().int() })
  .nullable();

export const profileSchema = z.object({
  pseudo: z.string(),
  bio: z.string().nullable(),
  memberSince: z.iso.datetime(),
  totalLikes: z.number().int(),
  graffs: z.array(graffCardSchema),
});
export type Profile = z.infer<typeof profileSchema>;

export const updateProfileBodySchema = z.object({
  bio: z
    .string()
    .trim()
    .max(280, 'La bio fait au plus 280 caractères.')
    .transform((v) => (v === '' ? null : v))
    .nullable(),
});
