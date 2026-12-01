import {
  WALL_CODE_PATTERN,
  acquireLockBodySchema,
  adminReleaseBodySchema,
  lockTokenBodySchema,
} from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../../lib/clock.js';
import { requireRole, requireVerifiedUser } from '../../plugins/auth.js';
import { RATE_LIMITS } from '../../plugins/rate-limit.js';
import { parseInput } from '../../plugins/validation.js';
import type { LockService } from './lock.service.js';

const wallParams = z.object({ code: z.string().regex(WALL_CODE_PATTERN, 'Code de mur invalide.') });

export function lockRoutes(
  app: FastifyInstance,
  { locks, clock }: { locks: LockService; clock: Clock },
): void {
  const lockLimit = { rateLimit: RATE_LIMITS.lock };

  app.post('/walls/:code/lock', { config: lockLimit }, async (request) => {
    const { user } = requireVerifiedUser(request, clock);
    const { code } = parseInput(wallParams, request.params);
    const { editSessionId } = parseInput(acquireLockBodySchema, request.body);
    return locks.acquire(user, editSessionId, code);
  });

  app.post('/walls/:code/lock/takeover', { config: lockLimit }, async (request) => {
    const { user } = requireVerifiedUser(request, clock);
    const { code } = parseInput(wallParams, request.params);
    const { editSessionId } = parseInput(acquireLockBodySchema, request.body);
    return locks.takeover(user, editSessionId, code);
  });

  /** Heartbeat de secours, quand la connexion temps réel est indisponible. */
  app.post('/walls/:code/lock/heartbeat', async (request) => {
    const { user } = requireVerifiedUser(request, clock);
    const { code } = parseInput(wallParams, request.params);
    const { token } = parseInput(lockTokenBodySchema, request.body);
    return locks.heartbeat(user, code, token);
  });

  /** Page quittée : mise en attente immédiate (envoyée avec `keepalive` à la fermeture). */
  app.post('/walls/:code/lock/pause', async (request, reply) => {
    const { user } = requireVerifiedUser(request, clock);
    const { code } = parseInput(wallParams, request.params);
    const { token } = parseInput(lockTokenBodySchema, request.body);
    await locks.pause(user, code, token);
    return reply.status(204).send();
  });

  app.delete('/walls/:code/lock', async (request, reply) => {
    const { user } = requireVerifiedUser(request, clock);
    const { code } = parseInput(wallParams, request.params);
    const { token } = parseInput(lockTokenBodySchema, request.body);
    await locks.release(user, code, token);
    return reply.status(204).send();
  });

  app.get('/admin/locks', async (request) => {
    requireRole(request, clock, 'ADMIN');
    return { locks: await locks.listActive() };
  });

  app.delete('/admin/locks/:code', async (request, reply) => {
    const { user } = requireRole(request, clock, 'ADMIN');
    const { code } = parseInput(wallParams, request.params);
    const { reason } = parseInput(adminReleaseBodySchema, request.body);
    await locks.forceRelease(user, code, reason);
    return reply.status(204).send();
  });
}
