import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { User, Wall } from '../../generated/prisma/client.js';
import { DAY, MINUTE } from '../../lib/clock.js';
import { AppError } from '../../plugins/errors.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../../test/db.js';
import { createLockService } from '../../test/locks.js';

const db = createTestDatabase();

/** Code d'erreur d'une promesse rejetée par une AppError. */
async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  throw new Error('La promesse aurait dû échouer.');
}

describe('LockService', () => {
  let wall: Wall;
  let alice: User;
  let bob: User;

  beforeEach(async () => {
    await resetDatabase(db);
    wall = await createWall(db, 'B1-F00-Z01-W01');
    alice = await createUser(db, 'alice', { verified: true });
    bob = await createUser(db, 'bob', { verified: true });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  describe('acquisition', () => {
    it('ne donne le mur qu’à un seul de 50 clients simultanés', async () => {
      const { service } = createLockService(db);
      const users = await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          createUser(db, `concurrent_${String(i)}`, { verified: true }),
        ),
      );
      const results = await Promise.allSettled(
        users.map((user) => service.acquire(user, randomUUID(), wall.code)),
      );

      const granted = results.filter((r) => r.status === 'fulfilled');
      const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(granted).toHaveLength(1);
      expect(refused).toHaveLength(49);
      expect(
        refused.every((r) => r.reason instanceof AppError && r.reason.code === 'WALL_LOCKED'),
      ).toBe(true);
      expect(await db.wallLock.count()).toBe(1);
      expect((await db.wall.findUniqueOrThrow({ where: { id: wall.id } })).status).toBe('LOCKED');
    });

    it('respecte la limite d’un verrou par utilisateur, même en parallèle', async () => {
      const { service } = createLockService(db);
      const walls = await Promise.all(
        [2, 3, 4, 5, 6].map((n) => createWall(db, `B1-F00-Z01-W0${String(n)}`)),
      );
      const results = await Promise.allSettled(
        walls.map((w) => service.acquire(alice, randomUUID(), w.code)),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const reasons: unknown[] = results.flatMap((r) =>
        r.status === 'rejected' ? [r.reason as unknown] : [],
      );
      expect(reasons.every((e) => e instanceof AppError && e.code === 'LOCK_LIMIT')).toBe(true);
      expect(await db.wallLock.count({ where: { userId: alice.id } })).toBe(1);
    });

    it('refuse un mur inexistant', async () => {
      const { service } = createLockService(db);
      expect(await errorCode(service.acquire(alice, randomUUID(), 'B1-F00-Z01-W99'))).toBe(
        'NOT_FOUND',
      );
    });

    it('annonce le nom de celui qui peint', async () => {
      const { service } = createLockService(db);
      await service.acquire(alice, randomUUID(), wall.code);
      await expect(service.acquire(bob, randomUUID(), wall.code)).rejects.toMatchObject({
        code: 'WALL_LOCKED',
        message: 'Ce mur est en cours de peinture par alice.',
      });
    });

    it('diffuse le changement de statut à l’étage', async () => {
      const { service, notifier } = createLockService(db);
      await service.acquire(alice, randomUUID(), wall.code);
      expect(notifier.statuses.at(-1)).toMatchObject({
        wallCode: wall.code,
        floorIndex: 0,
        status: 'in_progress',
        lockedBy: { pseudo: 'alice' },
      });
    });
  });

  describe('bail et délai de garde', () => {
    it('passe en attente à l’expiration du bail : l’éditeur peut reprendre, pas un autre', async () => {
      const { service, clock } = createLockService(db);
      const grant = await service.acquire(alice, randomUUID(), wall.code);

      clock.advance(91_000);
      expect((await service.reap()).idled).toBe(1);
      const lock = await db.wallLock.findUniqueOrThrow({ where: { wallId: wall.id } });
      expect(lock.state).toBe('IDLE');
      expect(lock.holdExpiresAt?.getTime()).toBe(clock.now().getTime() + 30 * MINUTE);

      expect(await errorCode(service.acquire(bob, randomUUID(), wall.code))).toBe('WALL_LOCKED');

      const resumed = await service.acquire(alice, randomUUID(), wall.code);
      expect(resumed.resumed).toBe(true);
      expect(resumed.state).toBe('EDITING');
      expect(resumed.version).toBeGreaterThan(grant.version);
      // L'ancien onglet n'a plus de droits.
      expect(await errorCode(service.heartbeat(alice, wall.code, grant.token))).toBe(
        'LOCK_INVALID',
      );
    });

    it('reprend l’édition sur un simple heartbeat si le réseau revient avant la fin du délai', async () => {
      const { service, clock } = createLockService(db);
      const grant = await service.acquire(alice, randomUUID(), wall.code);
      clock.advance(91_000);
      await service.reap();
      clock.advance(10 * MINUTE);
      await service.heartbeat(alice, wall.code, grant.token);
      expect((await db.wallLock.findUniqueOrThrow({ where: { wallId: wall.id } })).state).toBe(
        'EDITING',
      );
    });

    it('libère le mur après le délai de garde : un autre peut le prendre, l’ancien jeton ne vaut plus rien', async () => {
      const { service, clock, notifier } = createLockService(db);
      const session = randomUUID();
      const grant = await service.acquire(alice, session, wall.code);
      const draft = await db.draft.create({
        data: {
          wallId: wall.id,
          userId: alice.id,
          lockVersion: grant.version,
          strokesKey: 'k',
          layersMeta: [],
          snapshotKeys: [],
        },
      });

      clock.advance(91_000);
      await service.reap();
      clock.advance(30 * MINUTE + 1000);
      expect((await service.reap()).released).toBe(1);

      expect(await db.wallLock.count()).toBe(0);
      expect((await db.wall.findUniqueOrThrow({ where: { id: wall.id } })).status).toBe('FREE');
      expect(await db.draft.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({
        status: 'ABANDONED',
      });
      expect(notifier.revoked).toContainEqual({
        editSessionId: session,
        event: { wallCode: wall.code, reason: 'expired' },
      });

      const bobGrant = await service.acquire(bob, randomUUID(), wall.code);
      expect(bobGrant.version).toBeGreaterThan(grant.version);
      expect(await errorCode(service.heartbeat(alice, wall.code, grant.token))).toBe(
        'LOCK_INVALID',
      );
      expect(await errorCode(service.release(alice, wall.code, grant.token))).toBe('LOCK_INVALID');
      expect(await errorCode(service.verify(alice, wall.code, grant.token))).toBe('LOCK_INVALID');
      expect(await errorCode(service.acquire(alice, randomUUID(), wall.code))).toBe('WALL_LOCKED');
    });

    it('met le verrou en attente quand l’éditeur quitte la page, puis le rend à un nouvel onglet', async () => {
      const { service, clock } = createLockService(db);
      const grant = await service.acquire(alice, randomUUID(), wall.code);
      await service.pause(alice, wall.code, grant.token);
      const lock = await db.wallLock.findUniqueOrThrow({ where: { wallId: wall.id } });
      expect(lock.state).toBe('IDLE');
      expect(lock.holdExpiresAt?.getTime()).toBe(clock.now().getTime() + 30 * MINUTE);
      expect(await errorCode(service.acquire(bob, randomUUID(), wall.code))).toBe('WALL_LOCKED');
      await expect(service.acquire(alice, randomUUID(), wall.code)).resolves.toMatchObject({
        resumed: true,
      });
      // Un jeton périmé ne met rien en attente.
      await service.pause(alice, wall.code, grant.token);
      expect((await db.wallLock.findUniqueOrThrow({ where: { wallId: wall.id } })).state).toBe(
        'EDITING',
      );
    });

    it('avertit l’onglet quand le bail approche de sa fin sans heartbeat', async () => {
      const { service, clock, notifier } = createLockService(db);
      const session = randomUUID();
      await service.acquire(alice, session, wall.code);
      clock.advance(65_000);
      await service.reap();
      expect(notifier.expiring).toEqual([
        { editSessionId: session, event: { wallCode: wall.code, secondsLeft: 25 } },
      ]);
    });
  });

  describe('onglets multiples', () => {
    it('signale un mur ouvert ailleurs, puis transfère le verrou sur demande', async () => {
      const { service, notifier } = createLockService(db);
      const tabA = randomUUID();
      const tabB = randomUUID();
      const first = await service.acquire(alice, tabA, wall.code);

      expect(await errorCode(service.acquire(alice, tabB, wall.code))).toBe('LOCK_HELD_ELSEWHERE');

      const second = await service.takeover(alice, tabB, wall.code);
      expect(second.token).not.toBe(first.token);
      expect(second.version).toBeGreaterThan(first.version);
      expect(notifier.revoked).toContainEqual({
        editSessionId: tabA,
        event: { wallCode: wall.code, reason: 'takeover' },
      });

      // La sauvegarde tardive de l'ancien onglet est rejetée, par jeton comme par version.
      expect(await errorCode(service.verify(alice, wall.code, first.token, first.version))).toBe(
        'LOCK_INVALID',
      );
      expect(await errorCode(service.verify(alice, wall.code, second.token, first.version))).toBe(
        'LOCK_INVALID',
      );
      await expect(
        service.verify(alice, wall.code, second.token, second.version),
      ).resolves.toMatchObject({
        sessionId: tabB,
      });
    });

    it('refuse la reprise à quelqu’un qui ne détient pas le mur', async () => {
      const { service } = createLockService(db);
      await service.acquire(alice, randomUUID(), wall.code);
      expect(await errorCode(service.takeover(bob, randomUUID(), wall.code))).toBe('LOCK_INVALID');
    });

    it('rouvre le mur dans le même onglet sans conflit (rechargement de page)', async () => {
      const { service } = createLockService(db);
      const tab = randomUUID();
      await service.acquire(alice, tab, wall.code);
      const again = await service.acquire(alice, tab, wall.code);
      expect(again.resumed).toBe(true);
    });
  });

  describe('redémarrage du serveur', () => {
    it('réconcilie un état laissé en plan au démarrage', async () => {
      // État d'avant une panne : un verrou en édition dont le dernier heartbeat date de deux heures.
      const before = new Date('2026-06-01T08:00:00.000Z');
      await db.wallLock.create({
        data: {
          wallId: wall.id,
          userId: alice.id,
          sessionId: randomUUID(),
          token: 'a'.repeat(43),
          state: 'EDITING',
          version: 1,
          acquiredAt: before,
          leaseExpiresAt: new Date(before.getTime() + 90_000),
          lastHeartbeat: before,
        },
      });
      await db.wall.update({ where: { id: wall.id }, data: { status: 'LOCKED', lockCounter: 1 } });

      // Nouveau processus : premier passage du ménage, puis passage suivant après le délai de garde.
      const { service, clock } = createLockService(db);
      expect((await service.reap()).idled).toBe(1);
      clock.advance(30 * MINUTE + 1000);
      expect((await service.reap()).released).toBe(1);
      expect((await db.wall.findUniqueOrThrow({ where: { id: wall.id } })).status).toBe('FREE');
    });

    it('récupère un verrou mort même sans passage du ménage', async () => {
      const { service, clock } = createLockService(db);
      await service.acquire(alice, randomUUID(), wall.code);
      clock.advance(90_000 + 30 * MINUTE + 1000);
      const grant = await service.acquire(bob, randomUUID(), wall.code);
      expect(grant.resumed).toBe(false);
      expect((await db.wallLock.findUniqueOrThrow({ where: { wallId: wall.id } })).userId).toBe(
        bob.id,
      );
    });

    it('ne laisse jamais deux ménages tourner en même temps', async () => {
      const { service } = createLockService(db);
      // Une autre instance détient le verrou applicatif pendant ce test.
      const ran = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT GET_LOCK('lock_reaper', 0)`;
        try {
          return (await service.reap()).ran;
        } finally {
          await tx.$queryRaw`SELECT RELEASE_LOCK('lock_reaper')`;
        }
      });
      expect(ran).toBe(false);
      expect((await service.reap()).ran).toBe(true);
    });
  });

  describe('murs publiés', () => {
    async function publish(author: User, at: Date) {
      const version = await db.graffVersion.create({
        data: {
          wallId: wall.id,
          authorId: author.id,
          tags: [],
          strokesKey: 's',
          fullKey: 'f',
          mediumKey: 'm',
          thumbKey: 't',
          createdAt: at,
        },
      });
      await db.wall.update({
        where: { id: wall.id },
        data: { status: 'PUBLISHED', currentVersionId: version.id },
      });
    }

    it('réserve une nouvelle version à l’auteur seul, sans masquer la version publiée', async () => {
      const { service, clock, notifier } = createLockService(db);
      await publish(alice, clock.now());
      expect(await errorCode(service.acquire(bob, randomUUID(), wall.code))).toBe('WALL_NOT_FREE');

      await service.acquire(alice, randomUUID(), wall.code);
      const after = await db.wall.findUniqueOrThrow({ where: { id: wall.id } });
      expect(after.status).toBe('PUBLISHED');
      expect(after.currentVersionId).not.toBeNull();
      expect(notifier.statuses.at(-1)?.status).toBe('in_progress');
    });

    it('autorise la reprise par un autre après N jours si l’option est activée', async () => {
      const { service, clock } = createLockService(db, { overpaintAfterMs: 30 * DAY });
      await publish(alice, new Date(clock.now().getTime() - 31 * DAY));
      await expect(service.acquire(bob, randomUUID(), wall.code)).resolves.toMatchObject({
        resumed: false,
      });
    });
  });

  describe('abandon et administration', () => {
    it('libère le mur et garde le brouillon 24 h en lecture seule', async () => {
      const { service, clock } = createLockService(db);
      const grant = await service.acquire(alice, randomUUID(), wall.code);
      await db.draft.create({
        data: {
          wallId: wall.id,
          userId: alice.id,
          lockVersion: grant.version,
          strokesKey: 'k',
          layersMeta: [],
          snapshotKeys: [],
        },
      });
      await service.release(alice, wall.code, grant.token);

      expect(await db.wallLock.count()).toBe(0);
      expect((await db.wall.findUniqueOrThrow({ where: { id: wall.id } })).status).toBe('FREE');
      const draft = await db.draft.findFirstOrThrow();
      expect(draft.status).toBe('ABANDONED');
      expect(draft.expiresAt?.getTime()).toBe(clock.now().getTime() + DAY);
    });

    it('permet à un administrateur de forcer la libération, journalisée', async () => {
      const { service, notifier } = createLockService(db);
      const admin = await createUser(db, 'chef', { role: 'ADMIN', verified: true });
      const session = randomUUID();
      await service.acquire(alice, session, wall.code);

      await service.forceRelease(admin, wall.code, 'Verrou bloqué depuis hier');

      expect(await db.wallLock.count()).toBe(0);
      expect(await db.auditLog.findFirstOrThrow()).toMatchObject({
        actorId: admin.id,
        action: 'lock.force_release',
        target: `wall:${wall.code}`,
        payload: expect.objectContaining({
          reason: 'Verrou bloqué depuis hier',
          holderId: alice.id,
        }) as unknown,
      });
      expect(notifier.revoked).toContainEqual({
        editSessionId: session,
        event: { wallCode: wall.code, reason: 'admin' },
      });
      expect(await service.listActive()).toEqual([]);
    });

    it('libère tous les verrous d’un utilisateur banni', async () => {
      const { service } = createLockService(db);
      await service.acquire(alice, randomUUID(), wall.code);
      expect(await service.releaseAllForUser(alice.id, 'banned')).toBe(1);
      expect(await db.wallLock.count()).toBe(0);
    });
  });
});
