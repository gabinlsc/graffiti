import { randomUUID } from 'node:crypto';
import {
  PERMANENT_BAN_UNTIL,
  apiErrorSchema,
  auditLogSchema,
  lockGrantSchema,
  moderatedUserListSchema,
  moderationQueueSchema,
  wallDetailResponseSchema,
} from '@opengraffiti/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type TestApp, cookieFor, createTestApp } from '../../test/app.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../../test/db.js';
import { publishVia } from '../../test/publish.js';

const db = createTestDatabase();

describe('modération', () => {
  let t: TestApp;
  let author: string;
  let mod: string;
  let admin: string;
  let reporters: string[];

  beforeEach(async () => {
    await resetDatabase(db);
    for (const code of ['B1-F00-Z01-W01', 'B1-F00-Z01-W02']) await createWall(db, code);
    t = await createTestApp(db);
    author = await cookieFor(t, (await createUser(db, 'auteur', { verified: true })).id);
    mod = await cookieFor(
      t,
      (await createUser(db, 'modo', { verified: true, role: 'MODERATOR' })).id,
    );
    admin = await cookieFor(
      t,
      (await createUser(db, 'chef', { verified: true, role: 'ADMIN' })).id,
    );
    reporters = [];
    for (const pseudo of ['r1', 'r2', 'r3'])
      reporters.push(await cookieFor(t, (await createUser(db, pseudo, { verified: true })).id));
  });

  afterEach(async () => {
    await t.app.close();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const report = (id: string, cookie: string | undefined, reason = 'HATE', comment?: string) =>
    t.request('POST', `/api/v1/graffs/${id}/report`, { reason, comment }, cookie);
  const errorCode = (response: { json: () => unknown }) =>
    apiErrorSchema.parse(response.json()).error.code;
  const queue = async (cookie: string) =>
    moderationQueueSchema.parse(
      (await t.request('GET', '/api/v1/moderation/queue', undefined, cookie)).json(),
    ).items;
  const floorVersion = async () => {
    const detail = wallDetailResponseSchema.parse(
      (await t.request('GET', '/api/v1/walls/B1-F00-Z01-W01')).json(),
    );
    return detail.wall.currentVersion;
  };

  it('masque un graff au troisième signalement distinct, de façon atomique', async () => {
    const graff = await publishVia(t, author, 'B1-F00-Z01-W01', 'Cible');

    expect(errorCode(await report(graff.id, undefined))).toBe('UNAUTHORIZED');
    expect(errorCode(await report(graff.id, author))).toBe('OWN_GRAFF');
    expect(errorCode(await report(graff.id, reporters[0], 'NIMPORTE'))).toBe('VALIDATION_FAILED');

    const [r1, r2, r3] = reporters as [string, string, string];
    expect((await report(graff.id, r1, 'HATE', 'Insulte visible')).statusCode).toBe(201);
    // Un même compte ne compte qu'une fois.
    expect((await report(graff.id, r1, 'SPAM')).statusCode).toBe(201);
    expect((await report(graff.id, r2, 'SPAM')).statusCode).toBe(201);
    expect((await floorVersion())?.hidden).toBe(false);

    const [first] = await Promise.all([report(graff.id, r3), report(graff.id, r3)]);
    expect(first.statusCode).toBe(201);
    expect(await db.report.count({ where: { versionId: graff.id } })).toBe(3);

    const version = await floorVersion();
    expect(version).toMatchObject({ hidden: true, textures: null });
    expect((await t.request('GET', `/api/v1/graffs/${graff.id}`)).statusCode).toBe(404);
    expect(await db.auditLog.count({ where: { action: 'graff.auto_hide' } })).toBe(1);

    const items = await queue(mod);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      versionId: graff.id,
      hidden: true,
      reportCount: 3,
      reasons: { HATE: 2, SPAM: 1 },
      comments: ['Insulte visible'],
      author: { pseudo: 'auteur' },
    });
  });

  it('réserve la file et les décisions aux modérateurs, et journalise chaque décision', async () => {
    const graff = await publishVia(t, author, 'B1-F00-Z01-W01');
    await report(graff.id, reporters[0]);

    expect(errorCode(await t.request('GET', '/api/v1/moderation/queue', undefined, author))).toBe(
      'FORBIDDEN',
    );
    const decide = (action: string, note: string, cookie = mod) =>
      t.request('POST', `/api/v1/moderation/graffs/${graff.id}/decision`, { action, note }, cookie);
    expect(errorCode(await decide('hide', 'x'))).toBe('VALIDATION_FAILED');

    expect((await decide('hide', 'Propos haineux')).statusCode).toBe(204);
    expect((await floorVersion())?.hidden).toBe(true);
    expect(await queue(mod)).toHaveLength(0);
    expect((await db.report.findFirstOrThrow()).status).toBe('ACTIONED');

    // Rétabli, puis signalé de nouveau : seuls les nouveaux signalements comptent.
    expect((await decide('restore', 'Erreur de jugement', admin)).statusCode).toBe(204);
    expect((await floorVersion())?.hidden).toBe(false);
    await report(graff.id, reporters[1]);
    const items = await queue(mod);
    expect(items[0]).toMatchObject({ hidden: false, reportCount: 1 });

    const audit = auditLogSchema.parse(
      (await t.request('GET', '/api/v1/admin/audit?action=graff', undefined, admin)).json(),
    );
    expect(audit.entries.map((entry) => [entry.action, entry.actor?.pseudo])).toEqual([
      ['graff.restore', 'chef'],
      ['graff.hide', 'modo'],
    ]);
    expect(audit.entries[1]?.payload).toMatchObject({ note: 'Propos haineux', closedReports: 1 });
    expect(errorCode(await t.request('GET', '/api/v1/admin/audit', undefined, mod))).toBe(
      'FORBIDDEN',
    );
  });

  it('suspend un compte : sessions fermées, verrous libérés, connexion refusée', async () => {
    const lock = await t.request(
      'POST',
      '/api/v1/walls/B1-F00-Z01-W02/lock',
      { editSessionId: randomUUID() },
      author,
    );
    lockGrantSchema.parse(lock.json());
    expect(await db.wallLock.count()).toBe(1);

    const ban = (pseudo: string, days: number | null, cookie = mod) =>
      t.request(
        'POST',
        `/api/v1/moderation/users/${pseudo}/ban`,
        { days, reason: 'Spam répété' },
        cookie,
      );
    expect(errorCode(await ban('modo', 7))).toBe('SELF_ACTION');
    expect(errorCode(await ban('chef', 7))).toBe('FORBIDDEN');
    expect(errorCode(await ban('inconnu', 7))).toBe('NOT_FOUND');

    expect((await ban('Auteur', 7)).statusCode).toBe(204);
    expect(await db.wallLock.count()).toBe(0);
    expect(await db.session.count({ where: { user: { pseudo: 'auteur' } } })).toBe(0);
    expect((await t.request('GET', '/api/v1/me', undefined, author)).json()).toEqual({
      user: null,
    });

    const users = moderatedUserListSchema.parse(
      (await t.request('GET', '/api/v1/moderation/users', undefined, mod)).json(),
    ).users;
    expect(users.find((user) => user.pseudo === 'auteur')).toMatchObject({
      banReason: 'Spam répété',
      role: 'USER',
    });

    // Un admin peut suspendre un modérateur, définitivement.
    expect((await ban('modo', null, admin)).statusCode).toBe(204);
    const modo = await db.user.findUniqueOrThrow({ where: { pseudoLower: 'modo' } });
    expect(modo.bannedUntil?.toISOString()).toBe(PERMANENT_BAN_UNTIL);
    expect(errorCode(await t.request('GET', '/api/v1/moderation/queue', undefined, mod))).toBe(
      'UNAUTHORIZED',
    );

    expect(
      (
        await t.request(
          'POST',
          '/api/v1/moderation/users/auteur/unban',
          { note: 'Sanction levée' },
          admin,
        )
      ).statusCode,
    ).toBe(204);
    expect(
      (await db.user.findUniqueOrThrow({ where: { pseudoLower: 'auteur' } })).bannedUntil,
    ).toBeNull();
  });

  it('laisse les administrateurs changer les rôles, sauf le leur', async () => {
    const setRole = (pseudo: string, role: string, cookie = admin) =>
      t.request('PUT', `/api/v1/admin/users/${pseudo}/role`, { role, note: 'Renfort' }, cookie);
    expect(errorCode(await setRole('r1', 'MODERATOR', mod))).toBe('FORBIDDEN');
    expect(errorCode(await setRole('chef', 'USER'))).toBe('SELF_ACTION');
    expect((await setRole('r1', 'MODERATOR')).statusCode).toBe(204);

    const found = moderatedUserListSchema.parse(
      (await t.request('GET', '/api/v1/moderation/users?q=R', undefined, mod)).json(),
    ).users;
    expect(found.map((user) => [user.pseudo, user.role])).toEqual([
      ['r1', 'MODERATOR'],
      ['r2', 'USER'],
      ['r3', 'USER'],
    ]);
    const entry = await db.auditLog.findFirstOrThrow({ where: { action: 'user.role.set' } });
    expect(entry.payload).toEqual({ from: 'USER', to: 'MODERATOR', note: 'Renfort' });
  });

  it('pagine le journal d’audit', async () => {
    for (let i = 0; i < 55; i++) {
      await db.auditLog.create({
        data: {
          action: 'test.entry',
          target: `n:${String(i)}`,
          payload: {},
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
        },
      });
    }
    const first = auditLogSchema.parse(
      (await t.request('GET', '/api/v1/admin/audit', undefined, admin)).json(),
    );
    expect(first.entries).toHaveLength(50);
    expect(first.entries[0]?.target).toBe('n:54');
    expect(first.next).not.toBeNull();
    const second = auditLogSchema.parse(
      (
        await t.request('GET', `/api/v1/admin/audit?before=${first.next ?? ''}`, undefined, admin)
      ).json(),
    );
    expect(second.entries.map((entry) => entry.target)).toEqual([
      'n:4',
      'n:3',
      'n:2',
      'n:1',
      'n:0',
    ]);
    expect(second.next).toBeNull();
  });
});
