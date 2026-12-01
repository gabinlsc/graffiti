import { updateProfileBodySchema } from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../../lib/clock.js';
import { requireUser } from '../../plugins/auth.js';
import { parseInput } from '../../plugins/validation.js';
import type { SocialService } from './social.service.js';

const graffParams = z.object({
  id: z.string().regex(/^[a-z0-9]{10,40}$/i, 'Identifiant invalide.'),
});
const userParams = z.object({ pseudo: z.string().min(1).max(40) });

export function socialRoutes(
  app: FastifyInstance,
  { social, clock }: { social: SocialService; clock: Clock },
): void {
  app.get('/graffs/:id', async (request) => {
    const { id } = parseInput(graffParams, request.params);
    return social.detail(id, request.auth?.user ?? null);
  });

  app.post('/graffs/:id/like', async (request) => {
    const { user } = requireUser(request, clock);
    const { id } = parseInput(graffParams, request.params);
    return social.like(user, id);
  });

  app.delete('/graffs/:id/like', async (request) => {
    const { user } = requireUser(request, clock);
    const { id } = parseInput(graffParams, request.params);
    return social.unlike(user, id);
  });

  app.get('/graffs/:id/timelapse', async (request, reply) => {
    const { id } = parseInput(graffParams, request.params);
    const bytes = await social.timelapse(id);
    return reply
      .header('content-type', 'application/octet-stream')
      .header('cache-control', 'public, max-age=86400')
      .send(Buffer.from(bytes));
  });

  app.get('/explore/latest', async () => ({ graffs: await social.latest() }));
  app.get('/explore/top', async () => ({ graffs: await social.topOfWeek() }));
  app.get('/explore/random-free-wall', async () => social.randomFreeWall());

  app.get('/users/:pseudo', async (request) => {
    const { pseudo } = parseInput(userParams, request.params);
    return social.profile(pseudo);
  });

  app.patch('/me', async (request, reply) => {
    const { user } = requireUser(request, clock);
    const { bio } = parseInput(updateProfileBodySchema, request.body);
    await social.updateBio(user, bio);
    return reply.status(204).send();
  });
}
