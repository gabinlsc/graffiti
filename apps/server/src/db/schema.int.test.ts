import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../test/db.js';

/** Vérifie que le rejet provient bien d'une contrainte d'unicité de la BDD. */
async function expectUniqueViolation(promise: Promise<unknown>): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  expect((error as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');
}

function lockData(wallId: number, userId: string, token: string) {
  const now = new Date();
  return {
    wallId,
    userId,
    sessionId: `session-${token}`,
    token,
    state: 'EDITING' as const,
    version: 1,
    acquiredAt: now,
    leaseExpiresAt: new Date(now.getTime() + 90_000),
    lastHeartbeat: now,
  };
}

describe('contraintes du schéma', () => {
  const db = createTestDatabase();

  beforeEach(async () => {
    await resetDatabase(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('interdit deux verrous sur le même mur (clé primaire wall_id)', async () => {
    const wall = await createWall(db);
    const alice = await createUser(db, 'alice');
    const bob = await createUser(db, 'bob');

    await db.wallLock.create({ data: lockData(wall.id, alice.id, 'jeton-a') });
    await expectUniqueViolation(db.wallLock.create({ data: lockData(wall.id, bob.id, 'jeton-b') }));
    expect(await db.wallLock.count()).toBe(1);
  });

  it('garantit l’unicité des pseudos sans tenir compte de la casse', async () => {
    await createUser(db, 'StreetNacre');
    await expectUniqueViolation(
      db.user.create({
        data: {
          pseudo: 'streetnacre',
          pseudoLower: 'streetnacre',
          email: 'autre@exemple.test',
          passwordHash: 'x',
        },
      }),
    );
  });

  it('supprime sessions et verrous avec l’utilisateur', async () => {
    const wall = await createWall(db);
    const user = await createUser(db);
    await db.session.create({
      data: { id: 'a'.repeat(64), userId: user.id, expiresAt: new Date(Date.now() + 60_000) },
    });
    await db.wallLock.create({ data: lockData(wall.id, user.id, 'jeton') });

    await db.user.delete({ where: { id: user.id } });

    expect(await db.session.count()).toBe(0);
    expect(await db.wallLock.count()).toBe(0);
    expect(await db.wall.count()).toBe(1);
  });

  it('empêche de supprimer un auteur qui a des graffs publiés', async () => {
    const wall = await createWall(db);
    const author = await createUser(db);
    await db.graffVersion.create({
      data: {
        wallId: wall.id,
        authorId: author.id,
        tags: [],
        strokesKey: 's',
        fullKey: 'f',
        mediumKey: 'm',
        thumbKey: 't',
      },
    });

    await expect(db.user.delete({ where: { id: author.id } })).rejects.toThrow();
  });

  it('conserve le mur quand sa version courante est supprimée', async () => {
    const wall = await createWall(db);
    const author = await createUser(db);
    const version = await db.graffVersion.create({
      data: {
        wallId: wall.id,
        authorId: author.id,
        tags: ['test'],
        strokesKey: 's',
        fullKey: 'f',
        mediumKey: 'm',
        thumbKey: 't',
      },
    });
    await db.wall.update({
      where: { id: wall.id },
      data: { currentVersionId: version.id, status: 'PUBLISHED' },
    });

    await db.graffVersion.delete({ where: { id: version.id } });

    const after = await db.wall.findUniqueOrThrow({ where: { id: wall.id } });
    expect(after.currentVersionId).toBeNull();
  });

  it('stocke les horodatages au milliseconde près', async () => {
    const wall = await createWall(db);
    const user = await createUser(db);
    const data = lockData(wall.id, user.id, 'jeton');
    data.leaseExpiresAt = new Date('2026-01-01T12:00:00.123Z');
    await db.wallLock.create({ data });

    const stored = await db.wallLock.findUniqueOrThrow({ where: { wallId: wall.id } });
    expect(stored.leaseExpiresAt.toISOString()).toBe('2026-01-01T12:00:00.123Z');
  });
});
