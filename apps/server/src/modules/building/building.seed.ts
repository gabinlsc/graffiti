import type { Database } from '../../db/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { generatedBuilding } from './building.cache.js';

export interface SeedReport {
  buildingId: number;
  created: number;
  updated: number;
  unchanged: number;
  /** Murs dont la géométrie a changé mais qui sont peints, réservés ou déjà publiés : laissés tels quels. */
  preserved: string[];
  /** Murs présents en base mais plus produits par le générateur : jamais supprimés. */
  orphaned: string[];
}

export class SeedConflictError extends Error {
  constructor(slug: string, existingSeed: string, requestedSeed: string) {
    super(
      `Le bâtiment « ${slug} » existe déjà avec la graine « ${existingSeed} » ` +
        `(demandée : « ${requestedSeed} »). Changer la graine déplacerait tous les murs : refusé.`,
    );
    this.name = 'SeedConflictError';
  }
}

type WallRow = Prisma.WallUncheckedCreateInput;

const GEOMETRY_FIELDS = [
  'zoneId',
  'posX',
  'posY',
  'posZ',
  'yaw',
  'widthM',
  'heightM',
  'canvasW',
  'canvasH',
  'surface',
  'exterior',
] as const;

/**
 * Insère ou met à jour le bâtiment généré depuis la graine.
 * Idempotent : relancé avec la même graine, il ne modifie rien.
 * Il ne supprime jamais rien et ne touche jamais à un mur peint, réservé ou publié.
 */
export async function seedBuilding(db: Database, seed: string): Promise<SeedReport> {
  const generated = generatedBuilding(seed);

  return db.$transaction(
    async (tx) => {
      const existing = await tx.building.findUnique({ where: { slug: generated.slug } });
      if (existing !== null && existing.seed !== seed) {
        throw new SeedConflictError(generated.slug, existing.seed, seed);
      }
      const building =
        existing ??
        (await tx.building.create({
          data: { slug: generated.slug, name: generated.name, seed },
        }));

      // Étages et zones : petits volumes, upsert un par un.
      const rows: WallRow[] = [];
      for (const floor of generated.floors) {
        const floorRow = await tx.floor.upsert({
          where: { buildingId_index: { buildingId: building.id, index: floor.index } },
          update: { name: floor.name },
          create: { buildingId: building.id, index: floor.index, name: floor.name },
        });
        for (const zone of floor.zones) {
          const zoneRow = await tx.zone.upsert({
            where: { floorId_code: { floorId: floorRow.id, code: zone.code } },
            update: { kind: zone.kind, bounds: zone.bounds },
            create: { floorId: floorRow.id, code: zone.code, kind: zone.kind, bounds: zone.bounds },
          });
          for (const wall of zone.walls) {
            rows.push({
              code: wall.code,
              zoneId: zoneRow.id,
              posX: wall.position.x,
              posY: wall.position.y,
              posZ: wall.position.z,
              yaw: wall.yaw,
              widthM: wall.widthM,
              heightM: wall.heightM,
              canvasW: wall.canvasW,
              canvasH: wall.canvasH,
              surface: wall.surface,
              exterior: wall.exterior,
            });
          }
        }
      }

      const current = await tx.wall.findMany({
        where: { zone: { floor: { buildingId: building.id } } },
        include: { lock: { select: { wallId: true } }, _count: { select: { versions: true } } },
      });
      const byCode = new Map(current.map((wall) => [wall.code, wall]));
      const generatedCodes = new Set(rows.map((row) => row.code));

      const toCreate: WallRow[] = [];
      const report: SeedReport = {
        buildingId: building.id,
        created: 0,
        updated: 0,
        unchanged: 0,
        preserved: [],
        orphaned: current.filter((wall) => !generatedCodes.has(wall.code)).map((wall) => wall.code),
      };

      for (const row of rows) {
        const wall = byCode.get(row.code);
        if (wall === undefined) {
          toCreate.push(row);
          continue;
        }
        const changed = GEOMETRY_FIELDS.some((field) => wall[field] !== row[field]);
        if (!changed) {
          report.unchanged++;
          continue;
        }
        const untouched =
          wall.status === 'FREE' && wall.lock === null && wall._count.versions === 0;
        if (!untouched) {
          report.preserved.push(row.code);
          continue;
        }
        await tx.wall.update({ where: { id: wall.id }, data: row });
        report.updated++;
      }

      if (toCreate.length > 0) {
        report.created = (await tx.wall.createMany({ data: toCreate })).count;
      }
      return report;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
