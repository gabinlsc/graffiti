import { type Database, createDatabase } from '../db/prisma.js';
import type { Wall } from '../generated/prisma/client.js';
import { testEnv } from './test-env.js';

export function createTestDatabase(): Database {
  return createDatabase(testEnv());
}

/** Vide toutes les tables métier (la table des migrations est conservée). */
export async function resetDatabase(db: Database): Promise<void> {
  const tables = await db.$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'`;
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    for (const { name } of tables) {
      await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${name.replaceAll('`', '')}\``);
    }
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  });
}

let sequence = 0;

export async function createUser(
  db: Database,
  pseudo = `graffeur_${String(++sequence)}`,
  options: { verified?: boolean; role?: 'USER' | 'MODERATOR' | 'ADMIN' } = {},
) {
  return db.user.create({
    data: {
      pseudo,
      pseudoLower: pseudo.toLowerCase(),
      email: `${pseudo.toLowerCase()}@exemple.test`,
      passwordHash: 'hash-de-test',
      emailVerifiedAt: options.verified === true ? new Date('2026-01-01T00:00:00.000Z') : null,
      role: options.role ?? 'USER',
    },
  });
}

/** Crée un bâtiment minimal (1 étage, 1 zone) et renvoie un mur peignable. */
export async function createWall(
  db: Database,
  code = 'B1-F00-Z01-W01',
  slug = 'test',
): Promise<Wall> {
  const building = await db.building.upsert({
    where: { slug },
    update: {},
    create: { slug, name: 'Bâtiment de test', seed: 'graine' },
  });
  const floor = await db.floor.upsert({
    where: { buildingId_index: { buildingId: building.id, index: 0 } },
    update: {},
    create: { buildingId: building.id, index: 0, name: 'Rez-de-chaussée' },
  });
  const zone = await db.zone.upsert({
    where: { floorId_code: { floorId: floor.id, code: 'Z01' } },
    update: {},
    create: {
      floorId: floor.id,
      kind: 'ROOM',
      code: 'Z01',
      bounds: { minX: -5, minZ: -4, maxX: 5, maxZ: 4 },
    },
  });
  return db.wall.create({
    data: {
      code,
      zoneId: zone.id,
      posX: 0,
      posY: 1.5,
      posZ: 0,
      yaw: 0,
      widthM: 4,
      heightM: 3,
      canvasW: 1024,
      canvasH: 768,
      surface: 'CONCRETE',
      exterior: false,
    },
  });
}
