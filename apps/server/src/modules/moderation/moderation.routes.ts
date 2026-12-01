import {
  banBodySchema,
  moderationDecisionBodySchema,
  reportBodySchema,
  roleChangeBodySchema,
  unbanBodySchema,
} from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../../lib/clock.js';
import { requireRole, requireVerifiedUser } from '../../plugins/auth.js';
import { RATE_LIMITS } from '../../plugins/rate-limit.js';
import { parseInput } from '../../plugins/validation.js';
import type { ModerationService } from './moderation.service.js';

const graffParams = z.object({
  id: z.string().regex(/^[a-z0-9]{10,40}$/i, 'Identifiant invalide.'),
});
const userParams = z.object({ pseudo: z.string().min(1).max(40) });
const usersQuery = z.object({ q: z.string().trim().max(20).default('') });
const auditQuery = z.object({
  before: z
    .string()
    .regex(/^[a-z0-9]{10,40}$/i)
    .optional(),
  action: z
    .string()
    .regex(/^[a-z_.]{1,64}$/)
    .optional(),
});

export function moderationRoutes(
  app: FastifyInstance,
  { moderation, clock }: { moderation: ModerationService; clock: Clock },
): void {
  app.post(
    '/graffs/:id/report',
    { config: { rateLimit: RATE_LIMITS.report } },
    async (request, reply) => {
      const { user } = requireVerifiedUser(request, clock);
      const { id } = parseInput(graffParams, request.params);
      await moderation.report(user, id, parseInput(reportBodySchema, request.body));
      return reply.status(201).send({ reported: true });
    },
  );

  app.get('/moderation/queue', async (request) => {
    requireRole(request, clock, 'MODERATOR');
    return { items: await moderation.queue() };
  });

  app.post('/moderation/graffs/:id/decision', async (request, reply) => {
    const { user } = requireRole(request, clock, 'MODERATOR');
    const { id } = parseInput(graffParams, request.params);
    const { action, note } = parseInput(moderationDecisionBodySchema, request.body);
    await moderation.decide(user, id, action, note);
    return reply.status(204).send();
  });

  app.get('/moderation/users', async (request) => {
    requireRole(request, clock, 'MODERATOR');
    const { q } = parseInput(usersQuery, request.query);
    return { users: await moderation.users(q) };
  });

  app.post('/moderation/users/:pseudo/ban', async (request, reply) => {
    const { user } = requireRole(request, clock, 'MODERATOR');
    const { pseudo } = parseInput(userParams, request.params);
    await moderation.ban(user, pseudo, parseInput(banBodySchema, request.body));
    return reply.status(204).send();
  });

  app.post('/moderation/users/:pseudo/unban', async (request, reply) => {
    const { user } = requireRole(request, clock, 'MODERATOR');
    const { pseudo } = parseInput(userParams, request.params);
    const { note } = parseInput(unbanBodySchema, request.body);
    await moderation.unban(user, pseudo, note);
    return reply.status(204).send();
  });

  app.put('/admin/users/:pseudo/role', async (request, reply) => {
    const { user } = requireRole(request, clock, 'ADMIN');
    const { pseudo } = parseInput(userParams, request.params);
    const { role, note } = parseInput(roleChangeBodySchema, request.body);
    await moderation.setRole(user, pseudo, role, note);
    return reply.status(204).send();
  });

  app.get('/admin/audit', async (request) => {
    requireRole(request, clock, 'ADMIN');
    const { before, action } = parseInput(auditQuery, request.query);
    return moderation.audit(before, action);
  });
}
