import { randomUUID } from 'node:crypto';
import {
  type LayerMetaDto,
  type Stroke,
  apiErrorSchema,
  encodeStrokes,
  floorResponseSchema,
  lockGrantSchema,
  publishResponseSchema,
  quantizeStroke,
  versionsResponseSchema,
} from '@opengraffiti/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type TestApp, cookieFor, createTestApp } from '../../test/app.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../../test/db.js';
import { RenderTimeoutError } from './renderer.js';

const db = createTestDatabase();
const WALL = 'B1-F00-Z01-W01';
const LAYERS: LayerMetaDto[] = [
  {
    slot: 0,
    name: 'Calque 1',
    visible: true,
    locked: false,
    opacity: 1,
    blend: 'normal',
    sketch: false,
  },
  {
    slot: 7,
    name: 'Esquisse',
    visible: true,
    locked: false,
    opacity: 0.6,
    blend: 'normal',
    sketch: true,
  },
];

function stroke(seed: number, layer = 0): Stroke {
  return quantizeStroke({
    tool: 'marker',
    layer,
    seed,
    color: [34, 227, 240],
    size: 20,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [
      { x: 100, y: 100 + seed, p: 0.5, t: 0 },
      { x: 600, y: 400, p: 0.5, t: 100 },
    ],
  });
}

describe('publication', () => {
  let t: TestApp;
  let alice: string;

  async function setup(renderer?: Parameters<typeof createTestApp>[2]) {
    t = await createTestApp(db, {}, renderer);
    alice = await cookieFor(t, (await createUser(db, 'alice', { verified: true })).id);
  }

  async function lockAndSave(cookie: string, strokes: Stroke[]) {
    const grant = lockGrantSchema.parse(
      (
        await t.request(
          'POST',
          `/api/v1/walls/${WALL}/lock`,
          { editSessionId: randomUUID() },
          cookie,
        )
      ).json(),
    );
    const saved = await t.request(
      'PATCH',
      `/api/v1/walls/${WALL}/draft`,
      {
        token: grant.token,
        version: grant.version,
        keep: 0,
        strokes: Buffer.from(encodeStrokes(strokes)).toString('base64'),
        layers: LAYERS,
      },
      cookie,
    );
    expect(saved.statusCode).toBe(200);
    return grant;
  }

  const publish = (
    grant: { token: string; version: number },
    cookie: string,
    extra: Record<string, unknown> = {},
  ) =>
    t.request(
      'POST',
      `/api/v1/walls/${WALL}/publish`,
      {
        token: grant.token,
        version: grant.version,
        title: 'Marée basse',
        description: null,
        tags: ['Néon', 'néon', 'friche'],
        ...extra,
      },
      cookie,
    );
  const code = (res: { json: () => unknown }) => apiErrorSchema.parse(res.json()).error.code;

  beforeEach(async () => {
    await resetDatabase(db);
    await createWall(db, WALL);
  });

  afterEach(async () => {
    await t.app.close();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('publie le brouillon : version créée, mur publié, verrou et brouillon supprimés, images servies', async () => {
    await setup();
    const grant = await lockAndSave(alice, [stroke(1), stroke(2, 7)]);
    const res = await publish(grant, alice);
    expect(res.statusCode, res.body).toBe(200);
    const { version } = publishResponseSchema.parse(res.json());
    expect(version).toMatchObject({
      title: 'Marée basse',
      tags: ['néon', 'friche'],
      author: { pseudo: 'alice' },
      current: true,
    });

    expect(await db.wallLock.count()).toBe(0);
    expect(await db.draft.count()).toBe(0);
    const wall = await db.wall.findUniqueOrThrow({ where: { code: WALL } });
    expect(wall).toMatchObject({ status: 'PUBLISHED', currentVersionId: version.id });

    for (const url of Object.values(version.textures ?? {})) {
      const image = await t.app.inject({ url });
      expect(image.statusCode, url).toBe(200);
      expect(image.rawPayload.subarray(8, 12).toString()).toBe('WEBP');
    }

    // Les brouillons ne sont jamais servis publiquement.
    expect((await t.app.inject({ url: '/media/drafts/x/strokes.bin' })).statusCode).toBe(404);

    const floor = floorResponseSchema.parse(
      (await t.request('GET', '/api/v1/buildings/test/floors/0')).json(),
    );
    expect(floor.walls.find((w) => w.code === WALL)).toMatchObject({
      status: 'published',
      currentVersion: { id: version.id },
    });
  });

  it('refuse de publier sans brouillon, ou avec seulement l’esquisse', async () => {
    await setup();
    const grant = lockGrantSchema.parse(
      (
        await t.request(
          'POST',
          `/api/v1/walls/${WALL}/lock`,
          { editSessionId: randomUUID() },
          alice,
        )
      ).json(),
    );
    expect(code(await publish(grant, alice))).toBe('NOTHING_TO_PUBLISH');
    await t.request(
      'PATCH',
      `/api/v1/walls/${WALL}/draft`,
      {
        token: grant.token,
        version: grant.version,
        keep: 0,
        strokes: Buffer.from(encodeStrokes([stroke(1, 7)])).toString('base64'),
        layers: LAYERS,
      },
      alice,
    );
    expect(code(await publish(grant, alice))).toBe('NOTHING_TO_PUBLISH');
    expect(await db.wallLock.count()).toBe(1);
  });

  it('refuse une publication avec un verrou périmé', async () => {
    await setup();
    const grant = await lockAndSave(alice, [stroke(1)]);
    await t.request(
      'POST',
      `/api/v1/walls/${WALL}/lock/takeover`,
      { editSessionId: randomUUID() },
      alice,
    );
    expect(code(await publish(grant, alice))).toBe('LOCK_INVALID');
    expect(await db.graffVersion.count()).toBe(0);
  });

  it('valide titre et tags', async () => {
    await setup();
    const grant = await lockAndSave(alice, [stroke(1)]);
    expect(code(await publish(grant, alice, { title: 'x'.repeat(61) }))).toBe('VALIDATION_FAILED');
    expect(code(await publish(grant, alice, { tags: ['a', 'b', 'c', 'd', 'e', 'f'] }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(code(await publish(grant, alice, { tags: ['avec espace'] }))).toBe('VALIDATION_FAILED');
  });

  it('garde le verrou si le rendu échoue ou dépasse le délai', async () => {
    await setup({ render: () => Promise.reject(new RenderTimeoutError()) });
    const grant = await lockAndSave(alice, [stroke(1)]);
    const res = await publish(grant, alice);
    expect(res.statusCode).toBe(503);
    expect(apiErrorSchema.parse(res.json()).error).toMatchObject({
      code: 'RENDER_FAILED',
      message: expect.stringMatching(/trop de temps/) as unknown,
    });
    expect(await db.wallLock.count()).toBe(1);
    expect(await db.draft.count()).toBe(1);
    expect(await db.graffVersion.count()).toBe(0);
  });

  it('empile les versions de l’auteur, sans masquer la précédente avant publication', async () => {
    await setup();
    const first = publishResponseSchema.parse(
      (await publish(await lockAndSave(alice, [stroke(1)]), alice)).json(),
    ).version;
    const bob = await cookieFor(t, (await createUser(db, 'bob', { verified: true })).id);
    expect(
      code(
        await t.request('POST', `/api/v1/walls/${WALL}/lock`, { editSessionId: randomUUID() }, bob),
      ),
    ).toBe('WALL_NOT_FREE');

    const grant = await lockAndSave(alice, [stroke(5)]);
    expect((await db.wall.findUniqueOrThrow({ where: { code: WALL } })).currentVersionId).toBe(
      first.id,
    );
    const second = publishResponseSchema.parse(
      (await publish(grant, alice, { title: 'Marée haute' })).json(),
    ).version;

    const { versions } = versionsResponseSchema.parse(
      (await t.request('GET', `/api/v1/walls/${WALL}/versions`)).json(),
    );
    expect(versions.map((v) => [v.title, v.current])).toEqual([
      ['Marée haute', true],
      ['Marée basse', false],
    ]);
    expect(second.id).not.toBe(first.id);
  });
});
