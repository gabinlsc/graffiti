import { z } from 'zod';

/**
 * Réponse de la route de santé `/api/v1/health`.
 * Toujours en HTTP 200 tant que le processus répond : l'état de la base est porté par `status`.
 */
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  database: z.enum(['ok', 'unavailable']),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
