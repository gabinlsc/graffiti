import {
  DRAFT_LIMITS,
  STROKE_LIMITS,
  WALL_CODE_PATTERN,
  draftDeltaBodySchema,
  draftSnapshotBodySchema,
} from '@opengraffiti/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../../lib/clock.js';
import { requireUser, requireVerifiedUser } from '../../plugins/auth.js';
import { parseInput } from '../../plugins/validation.js';
import type { DraftService } from './draft.service.js';

const wallParams = z.object({ code: z.string().regex(WALL_CODE_PATTERN, 'Code de mur invalide.') });
const slotParams = wallParams.extend({
  slot: z.coerce
    .number()
    .int()
    .min(0)
    .max(STROKE_LIMITS.maxLayers - 1),
});
const draftParams = z.object({ id: z.string().regex(/^[a-z0-9]{10,40}$/i) });

/** Le base64 grossit les données d'un tiers : marge pour l'enveloppe JSON. */
const jsonLimit = (bytes: number) => Math.ceil(bytes * 1.37) + 64 * 1024;

function sendBinary(reply: FastifyReply, bytes: Uint8Array): FastifyReply {
  return reply
    .header('content-type', 'application/octet-stream')
    .header('cache-control', 'private, no-store')
    .send(Buffer.from(bytes));
}

export function draftRoutes(
  app: FastifyInstance,
  { drafts, clock }: { drafts: DraftService; clock: Clock },
): void {
  app.get('/walls/:code/draft', async (request) => {
    const { user } = requireUser(request, clock);
    const { code } = parseInput(wallParams, request.params);
    return { draft: await drafts.getForWall(user, code) };
  });

  app.get('/walls/:code/draft/strokes', async (request, reply) => {
    const { user } = requireUser(request, clock);
    const { code } = parseInput(wallParams, request.params);
    return sendBinary(reply, await drafts.strokesForWall(user, code));
  });

  app.get('/walls/:code/draft/snapshots/:slot', async (request, reply) => {
    const { user } = requireUser(request, clock);
    const { code, slot } = parseInput(slotParams, request.params);
    return sendBinary(reply, await drafts.snapshotForWall(user, code, slot));
  });

  app.patch(
    '/walls/:code/draft',
    {
      bodyLimit: jsonLimit(DRAFT_LIMITS.deltaBytes),
      config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    },
    async (request) => {
      const { user } = requireVerifiedUser(request, clock);
      const { code } = parseInput(wallParams, request.params);
      return drafts.save(user, code, parseInput(draftDeltaBodySchema, request.body));
    },
  );

  app.put(
    '/walls/:code/draft/snapshots/:slot',
    {
      bodyLimit: jsonLimit(DRAFT_LIMITS.snapshotBytes),
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { user } = requireVerifiedUser(request, clock);
      const { code, slot } = parseInput(slotParams, request.params);
      await drafts.saveSnapshot(
        user,
        code,
        slot,
        parseInput(draftSnapshotBodySchema, request.body),
      );
      return reply.status(204).send();
    },
  );

  app.get('/me/drafts', async (request) => {
    const { user } = requireUser(request, clock);
    return { drafts: await drafts.listMine(user) };
  });

  app.get('/me/drafts/:id/strokes', async (request, reply) => {
    const { user } = requireUser(request, clock);
    const { id } = parseInput(draftParams, request.params);
    return sendBinary(reply, await drafts.strokesById(user, id));
  });
}
