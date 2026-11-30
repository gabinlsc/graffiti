import {
  BUILDING_CONFIG,
  apiErrorSchema,
  buildingResponseSchema,
  floorResponseSchema,
} from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { createTestDatabase, createUser, resetDatabase } from '../../test/db.js';
import { testEnv } from '../../test/test-env.js';
import { generatedBuilding } from './building.cache.js';
import { seedBuilding } from './building.seed.js';

const SEED = 'graine-de-test';

describe('routes du bâtiment', () => {
  const db = createTestDatabase();
  let app: FastifyInstance;
  let lockedCode: string;
  let publishedCode: string;
  let hiddenCode: string;

  beforeAll(async () => {
    await resetDatabase(db);
    await seedBuilding(db, SEED);
    app = await buildApp({ env: { ...testEnv(), MEDIA_BASE_URL: '/media' }, db });

    const floor7 = await db.wall.findMany({
      where: { zone: { floor: { index: 7 } } },
      orderBy: { code: 'asc' },
      take: 3,
    });
    const [locked, published, hidden] = floor7;
    if (locked === undefined || published === undefined || hidden === undefined) {
      throw new Error('Étage 7 incomplet');
    }
    [lockedCode, publishedCode, hiddenCode] = [locked.code, published.code, hidden.code];

    const painter = await createUser(db, 'street_nacre');
    const now = new Date();
    await db.wallLock.create({
      data: {
        wallId: locked.id,
        userId: painter.id,
        sessionId: 's',
        token: 'jeton',
        state: 'EDITING',
        version: 1,
        acquiredAt: now,
        leaseExpiresAt: new Date(now.getTime() + 90_000),
        lastHeartbeat: now,
      },
    });
    for (const [wall, isHidden] of [
      [published, false],
      [hidden, true],
    ] as const) {
      const version = await db.graffVersion.create({
        data: {
          wallId: wall.id,
          authorId: painter.id,
          title: 'Titre',
          tags: [],
          strokesKey: 'strokes/x.bin',
          fullKey: `graffs/${String(wall.id)}/full.webp`,
          mediumKey: `graffs/${String(wall.id)}/medium.webp`,
          thumbKey: `graffs/${String(wall.id)}/thumb.webp`,
          hidden: isHidden,
        },
      });
      await db.wall.update({
        where: { id: wall.id },
        data: { status: 'PUBLISHED', currentVersionId: version.id },
      });
    }
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('résume le bâtiment par son slug ou son identifiant', async () => {
    const bySlug = await app.inject({ url: `/api/v1/buildings/${BUILDING_CONFIG.slug}` });
    expect(bySlug.statusCode).toBe(200);
    const body = buildingResponseSchema.parse(bySlug.json());
    const byId = await app.inject({ url: `/api/v1/buildings/${String(body.id)}` });
    expect(byId.json()).toEqual(bySlug.json());

    expect(body.floors).toHaveLength(15);
    expect(body.walls).toMatchObject({ inProgress: 1, published: 2 });
    expect(body.walls.free).toBe(body.walls.total - 3);
    expect(body.floors.find((f) => f.index === 7)?.walls).toMatchObject({
      inProgress: 1,
      published: 2,
    });
  });

  it('renvoie la géométrie et le statut de chaque mur d’un étage', async () => {
    const res = await app.inject({ url: `/api/v1/buildings/${BUILDING_CONFIG.slug}/floors/7` });
    expect(res.statusCode).toBe(200);
    const floor = floorResponseSchema.parse(res.json());
    const generated = generatedBuilding(SEED).floors.find((f) => f.index === 7);

    expect(floor.name).toBe('7e étage');
    expect(floor.walls).toHaveLength(
      generated?.zones.reduce((n, z) => n + z.walls.length, 0) ?? -1,
    );
    expect(floor.structure).toEqual(generated?.structure);

    const byCode = new Map(floor.walls.map((w) => [w.code, w]));
    expect(byCode.get(lockedCode)).toMatchObject({
      status: 'in_progress',
      lockedBy: { pseudo: 'street_nacre' },
    });
    const published = byCode.get(publishedCode);
    expect(published?.status).toBe('published');
    expect(published?.currentVersion?.textures?.thumb).toMatch(
      /^\/media\/graffs\/\d+\/thumb\.webp$/,
    );
    expect(byCode.get(hiddenCode)?.currentVersion).toMatchObject({ hidden: true, textures: null });
  });

  it('répond 404 pour un bâtiment ou un étage inexistant', async () => {
    for (const url of [
      '/api/v1/buildings/inconnu',
      '/api/v1/buildings/999',
      '/api/v1/buildings/1/floors/42',
    ]) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(404);
      expect(apiErrorSchema.parse(res.json()).error.code).toBe('NOT_FOUND');
    }
  });

  it('répond 400 pour des paramètres invalides', async () => {
    for (const url of [
      '/api/v1/buildings/Pas_Un_Slug',
      '/api/v1/buildings/1/floors/deux',
      '/api/v1/buildings/1/floors/1.5',
    ]) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(400);
      expect(apiErrorSchema.parse(res.json()).error.code).toBe('VALIDATION_FAILED');
    }
  });
});
