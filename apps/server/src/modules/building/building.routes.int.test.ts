import {
  BUILDING_CONFIG,
  apiErrorSchema,
  buildingResponseSchema,
  exteriorResponseSchema,
  floorResponseSchema,
  wallDetailResponseSchema,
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

  it('renvoie le détail d’un mur et son étage', async () => {
    const res = await app.inject({ url: `/api/v1/walls/${lockedCode}` });
    expect(res.statusCode).toBe(200);
    const detail = wallDetailResponseSchema.parse(res.json());
    expect(detail).toMatchObject({
      floorIndex: 7,
      floorName: '7e étage',
      buildingSlug: BUILDING_CONFIG.slug,
    });
    expect(detail.wall).toMatchObject({ code: lockedCode, status: 'in_progress' });

    const missing = await app.inject({ url: '/api/v1/walls/B1-F07-Z99-W99' });
    expect(missing.statusCode).toBe(404);
    const invalid = await app.inject({ url: '/api/v1/walls/pas-un-code' });
    expect(invalid.statusCode).toBe(400);
  });

  it('renvoie l’enveloppe extérieure du bâtiment', async () => {
    const res = await app.inject({ url: `/api/v1/buildings/${BUILDING_CONFIG.slug}/exterior` });
    expect(res.statusCode).toBe(200);
    const exterior = exteriorResponseSchema.parse(res.json());
    const generated = generatedBuilding(SEED);
    const expected = generated.floors
      .flatMap((f) => f.zones.flatMap((z) => z.walls))
      .filter((w) => w.exterior);

    expect(exterior.walls).toHaveLength(expected.length);
    expect(exterior.walls.every((w) => w.exterior)).toBe(true);
    expect(exterior.levels).toHaveLength(15);
    expect(exterior.windows.length).toBeGreaterThan(100);
    expect(exterior.roofStructure).toEqual(generated.floors.at(-1)?.structure);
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
