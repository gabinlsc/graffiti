import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../../db/prisma.js';
import { parseInput } from '../../plugins/validation.js';
import { WALL_CODE_PATTERN } from '@opengraffiti/shared';
import { getBuildingSummary, getExterior, getFloor, getWallByCode } from './building.service.js';

/** `:id` accepte un identifiant numérique ou un slug (`/buildings/vertigo`). */
const buildingRef = z.union([
  z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number),
  z.string().regex(/^[a-z0-9-]{1,64}$/),
]);

const buildingParams = z.object({ id: buildingRef });
const wallParams = z.object({ code: z.string().regex(WALL_CODE_PATTERN, 'Code de mur invalide.') });
const floorParams = z.object({
  id: buildingRef,
  index: z.coerce.number().int().min(-10).max(200),
});

export interface BuildingRoutesDeps {
  db: Database;
  mediaBaseUrl: string;
}

export function buildingRoutes(
  app: FastifyInstance,
  { db, mediaBaseUrl }: BuildingRoutesDeps,
): void {
  app.get('/buildings/:id', async (request) => {
    const { id } = parseInput(buildingParams, request.params);
    return getBuildingSummary(db, id);
  });

  app.get('/buildings/:id/exterior', async (request) => {
    const { id } = parseInput(buildingParams, request.params);
    return getExterior(db, id, mediaBaseUrl);
  });

  app.get('/walls/:code', async (request) => {
    const { code } = parseInput(wallParams, request.params);
    return getWallByCode(db, code, mediaBaseUrl);
  });

  app.get('/buildings/:id/floors/:index', async (request) => {
    const { id, index } = parseInput(floorParams, request.params);
    return getFloor(db, id, index, mediaBaseUrl);
  });
}
