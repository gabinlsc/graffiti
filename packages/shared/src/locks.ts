import { z } from 'zod';

/**
 * Règles du verrou de mur (voir docs/LOCKING.md). Les valeurs par défaut sont
 * surchargeables côté serveur par variables d'environnement.
 */
export const LOCK_DEFAULTS = {
  /** Durée du bail : sans heartbeat pendant ce délai, le verrou passe en attente (IDLE). */
  leaseSeconds: 90,
  /** Fréquence des heartbeats envoyés par l'éditeur. */
  heartbeatSeconds: 30,
  /** Délai pendant lequel un mur reste réservé à son éditeur parti (onglet fermé, réseau coupé). */
  draftHoldMinutes: 30,
  /** Conservation d'un brouillon abandonné, en lecture seule. */
  draftTtlHours: 24,
  maxActiveLocksPerUser: 1,
  /** Avertissement envoyé quand le bail approche de son terme sans heartbeat. */
  expiringWarningSeconds: 30,
} as const;

/** Identifiant d'édition propre à un onglet (UUID généré par le navigateur). */
export const editSessionIdSchema = z.uuid('Identifiant de session d’édition invalide.');

export const lockTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Jeton de verrou invalide.');

export const acquireLockBodySchema = z.object({ editSessionId: editSessionIdSchema });
export const lockTokenBodySchema = z.object({ token: lockTokenSchema });

export const LOCK_STATES = ['EDITING', 'IDLE'] as const;
export const lockStateSchema = z.enum(LOCK_STATES);

/** Verrou détenu : le jeton et la version sont exigés par toute opération d'édition. */
export const lockGrantSchema = z.object({
  wallCode: z.string(),
  token: lockTokenSchema,
  version: z.number().int().positive(),
  state: lockStateSchema,
  leaseExpiresAt: z.iso.datetime(),
  /** Vrai si le mur était déjà réservé par cet utilisateur (reprise d'un travail en cours). */
  resumed: z.boolean(),
});
export type LockGrant = z.infer<typeof lockGrantSchema>;

export const heartbeatResponseSchema = z.object({
  leaseExpiresAt: z.iso.datetime(),
});
export type HeartbeatResponse = z.infer<typeof heartbeatResponseSchema>;

/** Verrou actif, vu par l'administration. */
export const adminLockSchema = z.object({
  wallCode: z.string(),
  floorIndex: z.number().int(),
  user: z.object({ id: z.string(), pseudo: z.string() }),
  state: lockStateSchema,
  version: z.number().int(),
  acquiredAt: z.iso.datetime(),
  leaseExpiresAt: z.iso.datetime(),
  holdExpiresAt: z.iso.datetime().nullable(),
  lastHeartbeat: z.iso.datetime(),
});
export type AdminLock = z.infer<typeof adminLockSchema>;

export const adminReleaseBodySchema = z.object({
  reason: z.string().trim().min(3, 'Indique une raison (3 caractères au moins).').max(500),
});
