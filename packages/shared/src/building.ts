import { z } from 'zod';

/** Schémas de la géométrie du bâtiment, partagés entre l'API et la scène 3D. */

export const vec3Schema = z.object({ x: z.number(), y: z.number(), z: z.number() });
export type Vec3 = z.infer<typeof vec3Schema>;

/** Rectangle au sol (plan XZ). */
export const rectSchema = z.object({
  minX: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxZ: z.number(),
});
export type Rect = z.infer<typeof rectSchema>;

export const ZONE_KINDS = ['ROOM', 'CORRIDOR', 'STAIRWELL', 'FACADE', 'ROOF', 'BASEMENT'] as const;
export const zoneKindSchema = z.enum(ZONE_KINDS);
export type ZoneKind = z.infer<typeof zoneKindSchema>;

export const SURFACE_TYPES = [
  'CONCRETE',
  'BRICK',
  'PLASTER',
  'METAL_SHUTTER',
  'TILE',
  'WOOD_BOARD',
] as const;
export const surfaceTypeSchema = z.enum(SURFACE_TYPES);
export type SurfaceType = z.infer<typeof surfaceTypeSchema>;

export const STRUCTURE_MATERIALS = ['concrete', 'brick', 'plaster', 'metal', 'slab'] as const;

/** Volume plein aligné sur les axes (morceau de mur, linteau, dalle…), décor non peignable. */
export const boxSchema = z.object({
  center: vec3Schema,
  size: vec3Schema,
  material: z.enum(STRUCTURE_MATERIALS),
});
export type Box = z.infer<typeof boxSchema>;

export const decorSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('stairs'),
    bounds: rectSchema,
    baseY: z.number(),
    rise: z.number(),
  }),
  z.object({
    kind: z.literal('window'),
    center: vec3Schema,
    size: vec3Schema,
  }),
  z.object({
    kind: z.literal('elevator_door'),
    center: vec3Schema,
    yaw: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  z.object({
    kind: z.literal('light'),
    style: z.enum(['neon', 'work_lamp']),
    position: vec3Schema,
  }),
]);
export type Decor = z.infer<typeof decorSchema>;

/**
 * Mur peignable. `position` est le centre de la face peinte ; la normale de la face
 * (côté spectateur) vaut (sin yaw, 0, cos yaw).
 */
export const wallGeometrySchema = z.object({
  code: z.string(),
  position: vec3Schema,
  yaw: z.number(),
  widthM: z.number().positive(),
  heightM: z.number().positive(),
  canvasW: z.number().int().positive(),
  canvasH: z.number().int().positive(),
  surface: surfaceTypeSchema,
  exterior: z.boolean(),
});
export type WallGeometry = z.infer<typeof wallGeometrySchema>;

// ─── Réponses de l'API ──────────────────────────────────────────────────────

/** Statut d'affichage d'un mur : « en cours » prime sur « publié » (nouvelle version). */
export const WALL_DISPLAY_STATUSES = ['free', 'in_progress', 'published'] as const;
export const wallDisplayStatusSchema = z.enum(WALL_DISPLAY_STATUSES);
export type WallDisplayStatus = z.infer<typeof wallDisplayStatusSchema>;

export const wallCountsSchema = z.object({
  total: z.number().int().nonnegative(),
  free: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
  published: z.number().int().nonnegative(),
});
export type WallCounts = z.infer<typeof wallCountsSchema>;

export const floorSummarySchema = z.object({
  index: z.number().int(),
  code: z.string(),
  name: z.string(),
  elevation: z.number(),
  walls: wallCountsSchema,
});
export type FloorSummary = z.infer<typeof floorSummarySchema>;

export const buildingResponseSchema = z.object({
  id: z.number().int(),
  slug: z.string(),
  name: z.string(),
  footprint: z.object({ width: z.number(), depth: z.number() }),
  floorHeight: z.number(),
  walls: wallCountsSchema,
  floors: z.array(floorSummarySchema),
});
export type BuildingResponse = z.infer<typeof buildingResponseSchema>;

export const graffTexturesSchema = z.object({
  thumb: z.string(),
  medium: z.string(),
  full: z.string(),
});

export const floorWallSchema = wallGeometrySchema.extend({
  id: z.number().int(),
  zoneCode: z.string(),
  status: wallDisplayStatusSchema,
  lockedBy: z.object({ pseudo: z.string() }).nullable(),
  lockedSince: z.iso.datetime().nullable(),
  currentVersion: z
    .object({
      id: z.string(),
      title: z.string().nullable(),
      author: z.object({ pseudo: z.string() }),
      likeCount: z.number().int().nonnegative(),
      publishedAt: z.iso.datetime(),
      /** Masqué par la modération : la scène affiche un mur recouvert, sans texture. */
      hidden: z.boolean(),
      textures: graffTexturesSchema.nullable(),
    })
    .nullable(),
});
export type FloorWall = z.infer<typeof floorWallSchema>;

export const floorResponseSchema = z.object({
  buildingId: z.number().int(),
  index: z.number().int(),
  code: z.string(),
  name: z.string(),
  elevation: z.number(),
  zones: z.array(z.object({ code: z.string(), kind: zoneKindSchema, bounds: rectSchema })),
  structure: z.array(boxSchema),
  decor: z.array(decorSchema),
  walls: z.array(floorWallSchema),
});
export type FloorResponse = z.infer<typeof floorResponseSchema>;

/** `GET /walls/:code` : un mur et l'étage où il se trouve (URL profondes). */
export const wallDetailResponseSchema = z.object({
  buildingId: z.number().int(),
  buildingSlug: z.string(),
  floorIndex: z.number().int(),
  floorName: z.string(),
  wall: floorWallSchema,
});
export type WallDetailResponse = z.infer<typeof wallDetailResponseSchema>;

/**
 * `GET /buildings/:id/exterior` : l'enveloppe du bâtiment vue de dehors.
 * Murs de façade et du toit (avec leurs graffs), fenêtres et volumes du toit.
 */
export const exteriorResponseSchema = z.object({
  buildingId: z.number().int(),
  levels: z.array(z.object({ index: z.number().int(), elevation: z.number() })),
  walls: z.array(floorWallSchema),
  windows: z.array(decorSchema),
  roofStructure: z.array(boxSchema),
});
export type ExteriorResponse = z.infer<typeof exteriorResponseSchema>;
