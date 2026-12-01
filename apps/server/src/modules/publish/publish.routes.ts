import { WALL_CODE_PATTERN, publishBodySchema } from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../../lib/clock.js';
import { requireVerifiedUser } from '../../plugins/auth.js';
import { parseInput } from '../../plugins/validation.js';
import type { PublishService } from './publish.service.js';

const wallParams = z.object({ code: z.string().regex(WALL_CODE_PATTERN, 'Code de mur invalide.') });

export function publishRoutes(
  app: FastifyInstance,
  { publisher, clock }: { publisher: PublishService; clock: Clock },
): void {
  app.post(
    '/walls/:code/publish',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 hour',
          keyGenerator: (request) => request.auth?.user.id ?? request.ip,
        },
      },
    },
    async (request) => {
      const { user } = requireVerifiedUser(request, clock);
      const { code } = parseInput(wallParams, request.params);
      return {
        version: await publisher.publish(user, code, parseInput(publishBodySchema, request.body)),
      };
    },
  );

  app.get('/walls/:code/versions', async (request) => {
    const { code } = parseInput(wallParams, request.params);
    return { versions: await publisher.versions(code) };
  });
}
