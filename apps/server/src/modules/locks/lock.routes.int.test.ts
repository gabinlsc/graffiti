import { randomUUID } from 'node:crypto';
import {
  adminLockSchema,
  apiErrorSchema,
  floorResponseSchema,
  lockGrantSchema,
} from '@opengraffiti/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type TestApp, cookieFor, createTestApp } from '../../test/app.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../../test/db.js';

const db = createTestDatabase();
const WALL = 'B1-F00-Z01-W01';

describe('routes du verrou', () => {
  let t: TestApp;
  let alice: string;
  let bob: string;

  beforeEach(async () => {
    await resetDatabase(db);
    await createWall(db, WALL);
    t = await createTestApp(db);
    alice = await cookieFor(t, (await createUser(db, 'alice', { verified: true })).id);
    bob = await cookieFor(t, (await createUser(db, 'bob', { verified: true })).id);
  });

  afterEach(async () => {
    await t.app.close();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const code = (res: { json: () => unknown }) => apiErrorSchema.parse(res.json()).error.code;
  const acquire = (cookie: string | undefined, editSessionId = randomUUID()) =>
    t.request('POST', `/api/v1/walls/${WALL}/lock`, { editSessionId }, cookie);

  it('réserve un mur et le montre « en cours » dans l’étage', async () => {
    const res = await acquire(alice);
    expect(res.statusCode).toBe(200);
    const grant = lockGrantSchema.parse(res.json());
    expect(grant).toMatchObject({ wallCode: WALL, state: 'EDITING', resumed: false });

    const floor = floorResponseSchema.parse(
      (await t.request('GET', '/api/v1/buildings/test/floors/0')).json(),
    );
    expect(floor.walls.find((w) => w.code === WALL)).toMatchObject({
      status: 'in_progress',
      lockedBy: { pseudo: 'alice' },
    });

    const refused = await acquire(bob);
    expect(refused.statusCode).toBe(409);
    expect(code(refused)).toBe('WALL_LOCKED');
  });

  it('exige un compte connecté et un email vérifié', async () => {
    expect(code(await acquire(undefined))).toBe('UNAUTHORIZED');
    const unverified = await cookieFor(t, (await createUser(db, 'novice')).id);
    const res = await acquire(unverified);
    expect(res.statusCode).toBe(403);
    expect(code(res)).toBe('EMAIL_NOT_VERIFIED');
  });

  it('valide l’identifiant d’onglet et le jeton', async () => {
    expect(
      code(await t.request('POST', `/api/v1/walls/${WALL}/lock`, { editSessionId: 'x' }, alice)),
    ).toBe('VALIDATION_FAILED');
    expect(
      code(await t.request('DELETE', `/api/v1/walls/${WALL}/lock`, { token: 'court' }, alice)),
    ).toBe('VALIDATION_FAILED');
  });

  it('prolonge, reprend dans un autre onglet et abandonne', async () => {
    const first = lockGrantSchema.parse((await acquire(alice)).json());
    const beat = await t.request(
      'POST',
      `/api/v1/walls/${WALL}/lock/heartbeat`,
      { token: first.token },
      alice,
    );
    expect(beat.statusCode).toBe(200);

    const elsewhere = await acquire(alice);
    expect(code(elsewhere)).toBe('LOCK_HELD_ELSEWHERE');
    const taken = await t.request(
      'POST',
      `/api/v1/walls/${WALL}/lock/takeover`,
      { editSessionId: randomUUID() },
      alice,
    );
    const second = lockGrantSchema.parse(taken.json());

    const stale = await t.request(
      'DELETE',
      `/api/v1/walls/${WALL}/lock`,
      { token: first.token },
      alice,
    );
    expect(code(stale)).toBe('LOCK_INVALID');
    // Le jeton de quelqu'un d'autre ne sert à rien.
    expect(
      code(await t.request('DELETE', `/api/v1/walls/${WALL}/lock`, { token: second.token }, bob)),
    ).toBe('LOCK_INVALID');
    const released = await t.request(
      'DELETE',
      `/api/v1/walls/${WALL}/lock`,
      { token: second.token },
      alice,
    );
    expect(released.statusCode).toBe(204);
    expect((await acquire(bob)).statusCode).toBe(200);
  });

  it('réserve l’administration des verrous aux administrateurs', async () => {
    await acquire(alice);
    expect(code(await t.request('GET', '/api/v1/admin/locks', undefined, bob))).toBe('FORBIDDEN');

    const admin = await cookieFor(
      t,
      (await createUser(db, 'chef', { verified: true, role: 'ADMIN' })).id,
    );
    const list = z
      .object({ locks: z.array(adminLockSchema) })
      .parse((await t.request('GET', '/api/v1/admin/locks', undefined, admin)).json());
    expect(list.locks).toHaveLength(1);
    expect(list.locks[0]).toMatchObject({
      wallCode: WALL,
      user: { pseudo: 'alice' },
      floorIndex: 0,
    });

    expect(
      code(await t.request('DELETE', `/api/v1/admin/locks/${WALL}`, { reason: '' }, admin)),
    ).toBe('VALIDATION_FAILED');
    const forced = await t.request(
      'DELETE',
      `/api/v1/admin/locks/${WALL}`,
      { reason: 'Test de modération' },
      admin,
    );
    expect(forced.statusCode).toBe(204);
    expect(await db.wallLock.count()).toBe(0);
  });
});
