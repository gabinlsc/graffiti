import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, createUser, resetDatabase } from '../../test/db.js';
import { generatedBuilding } from './building.cache.js';
import { SeedConflictError, seedBuilding } from './building.seed.js';
import { allWalls } from './generator/generate.js';

const SEED = 'graine-de-test';
const expectedWalls = allWalls(generatedBuilding(SEED));

describe('seedBuilding', () => {
  const db = createTestDatabase();

  beforeEach(async () => {
    await resetDatabase(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('crée tout le bâtiment sur une base vide', async () => {
    const report = await seedBuilding(db, SEED);

    expect(report.created).toBe(expectedWalls.length);
    expect(await db.wall.count()).toBe(expectedWalls.length);
    expect(await db.floor.count()).toBe(15);
    const sample = expectedWalls[42];
    const stored = await db.wall.findUniqueOrThrow({ where: { code: sample?.code ?? '' } });
    expect({ x: stored.posX, y: stored.posY, z: stored.posZ }).toEqual(sample?.position);
  });

  it('est idempotent : relancé, il ne modifie rien', async () => {
    await seedBuilding(db, SEED);
    const report = await seedBuilding(db, SEED);

    expect(report).toMatchObject({ created: 0, updated: 0, unchanged: expectedWalls.length });
    expect(report.preserved).toEqual([]);
    expect(await db.wall.count()).toBe(expectedWalls.length);
    expect(await db.zone.count()).toBe(
      generatedBuilding(SEED).floors.reduce((sum, floor) => sum + floor.zones.length, 0),
    );
  });

  it('remet en état un mur libre mais ne touche jamais à un mur peint', async () => {
    await seedBuilding(db, SEED);
    const [freeCode, paintedCode] = [expectedWalls[0]?.code ?? '', expectedWalls[1]?.code ?? ''];
    const author = await createUser(db);
    const painted = await db.wall.findUniqueOrThrow({ where: { code: paintedCode } });
    const version = await db.graffVersion.create({
      data: {
        wallId: painted.id,
        authorId: author.id,
        tags: [],
        strokesKey: 's',
        fullKey: 'f',
        mediumKey: 'm',
        thumbKey: 't',
      },
    });
    // Simule une évolution du générateur : les deux murs ont désormais une autre géométrie en base.
    await db.wall.updateMany({
      where: { code: { in: [freeCode, paintedCode] } },
      data: { widthM: 99 },
    });
    await db.wall.update({
      where: { id: painted.id },
      data: { status: 'PUBLISHED', currentVersionId: version.id },
    });

    const report = await seedBuilding(db, SEED);

    expect(report.updated).toBe(1);
    expect(report.preserved).toEqual([paintedCode]);
    expect((await db.wall.findUniqueOrThrow({ where: { code: freeCode } })).widthM).toBe(
      expectedWalls[0]?.widthM,
    );
    const after = await db.wall.findUniqueOrThrow({ where: { code: paintedCode } });
    expect(after).toMatchObject({ widthM: 99, status: 'PUBLISHED', currentVersionId: version.id });
    expect(await db.graffVersion.count()).toBe(1);
  });

  it('conserve les murs qui ne sont plus générés', async () => {
    await seedBuilding(db, SEED);
    const zone = await db.zone.findFirstOrThrow();
    await db.wall.create({
      data: {
        code: 'B1-F00-Z99-W01',
        zoneId: zone.id,
        posX: 0,
        posY: 0,
        posZ: 0,
        yaw: 0,
        widthM: 2,
        heightM: 2,
        canvasW: 512,
        canvasH: 512,
        surface: 'CONCRETE',
        exterior: false,
      },
    });

    const report = await seedBuilding(db, SEED);

    expect(report.orphaned).toEqual(['B1-F00-Z99-W01']);
    expect(await db.wall.count()).toBe(expectedWalls.length + 1);
  });

  it('refuse de changer la graine d’un bâtiment existant', async () => {
    await seedBuilding(db, SEED);
    await expect(seedBuilding(db, 'autre-graine')).rejects.toBeInstanceOf(SeedConflictError);
    expect(await db.wall.count()).toBe(expectedWalls.length);
  });
});
