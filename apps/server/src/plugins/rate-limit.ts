import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from './errors.js';

/**
 * Limitation de débit par route (`config.rateLimit`), désactivée globalement par défaut.
 * Clé : l'adresse IP (derrière Nginx, celle transmise par X-Forwarded-For).
 */
export async function registerRateLimit(app: FastifyInstance, enabled: boolean): Promise<void> {
  if (!enabled) return;
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) =>
      new AppError(
        429,
        'RATE_LIMITED',
        `Trop de tentatives. Réessaie dans ${String(Math.max(1, Math.ceil(context.ttl / 1000)))} s.`,
      ),
  });
}

/** Limites nommées, utilisées dans la configuration des routes. */
export const RATE_LIMITS = {
  auth: { max: 5, timeWindow: '1 minute' },
  emailResend: { max: 3, timeWindow: '10 minutes' },
  /** Réservation de mur : par utilisateur connecté (à défaut, par IP). */
  lock: {
    max: 10,
    timeWindow: '1 minute',
    keyGenerator: (request: FastifyRequest) => request.auth?.user.id ?? request.ip,
  },
  /** Signalements : par utilisateur, pour éviter les campagnes de masquage. */
  report: {
    max: 10,
    timeWindow: '1 hour',
    keyGenerator: (request: FastifyRequest) => request.auth?.user.id ?? request.ip,
  },
} as const;
