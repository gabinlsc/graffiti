import {
  BUILDING_CONFIG,
  type BuildingResponse,
  type ExteriorResponse,
  type FloorResponse,
  type FloorWall,
  type Rect,
  type WallCounts,
  type WallDetailResponse,
  type WallDisplayStatus,
  floorCode,
  floorName,
  rectSchema,
  zoneKindSchema,
} from '@opengraffiti/shared';
import type { Database } from '../../db/prisma.js';
import type { Building, Prisma, WallStatus } from '../../generated/prisma/client.js';
import { AppError } from '../../plugins/errors.js';
import { generatedBuilding, generatedFloor } from './building.cache.js';

/** « En cours » prime : un mur publié dont l'auteur prépare une nouvelle version est en cours. */
export function displayStatus(status: WallStatus, hasLock: boolean): WallDisplayStatus {
  if (hasLock || status === 'LOCKED') return 'in_progress';
  return status === 'PUBLISHED' ? 'published' : 'free';
}

function emptyCounts(): WallCounts {
  return { total: 0, free: 0, inProgress: 0, published: 0 };
}

function addCount(counts: WallCounts, status: WallDisplayStatus, n: number): void {
  counts.total += n;
  if (status === 'free') counts.free += n;
  else if (status === 'in_progress') counts.inProgress += n;
  else counts.published += n;
}

/** Accepte un identifiant numérique ou un slug. */
export async function findBuilding(db: Database, ref: number | string): Promise<Building> {
  const building =
    typeof ref === 'number'
      ? await db.building.findUnique({ where: { id: ref } })
      : await db.building.findUnique({ where: { slug: ref } });
  if (building === null) {
    throw new AppError(404, 'NOT_FOUND', 'Ce bâtiment n’existe pas.');
  }
  return building;
}

interface CountRow {
  floorIndex: number;
  status: WallStatus;
  locked: bigint | number;
  n: bigint | number;
}

export async function getBuildingSummary(
  db: Database,
  ref: number | string,
): Promise<BuildingResponse> {
  const building = await findBuilding(db, ref);
  const floors = await db.floor.findMany({
    where: { buildingId: building.id },
    orderBy: { index: 'asc' },
  });
  // Agrégat unique : statut de chaque mur, croisé avec la présence d'un verrou.
  const rows = await db.$queryRaw<CountRow[]>`
    SELECT f.\`index\` AS floorIndex, w.status AS status, (l.wall_id IS NOT NULL) AS locked, COUNT(*) AS n
    FROM walls w
    JOIN zones z ON z.id = w.zone_id
    JOIN floors f ON f.id = z.floor_id
    LEFT JOIN wall_locks l ON l.wall_id = w.id
    WHERE f.building_id = ${building.id}
    GROUP BY f.\`index\`, w.status, locked`;

  const total = emptyCounts();
  const perFloor = new Map<number, WallCounts>(floors.map((floor) => [floor.index, emptyCounts()]));
  for (const row of rows) {
    const status = displayStatus(row.status, Number(row.locked) === 1);
    const n = Number(row.n);
    addCount(total, status, n);
    const counts = perFloor.get(row.floorIndex);
    if (counts !== undefined) addCount(counts, status, n);
  }

  return {
    id: building.id,
    slug: building.slug,
    name: building.name,
    footprint: { ...BUILDING_CONFIG.footprint },
    floorHeight: BUILDING_CONFIG.floorHeight,
    walls: total,
    floors: floors.map((floor) => ({
      index: floor.index,
      code: floorCode(floor.index),
      name: floor.name,
      elevation: floor.index * BUILDING_CONFIG.floorHeight,
      walls: perFloor.get(floor.index) ?? emptyCounts(),
    })),
  };
}

/** Relations nécessaires pour afficher un mur : verrou (auteur, date) et version publiée. */
export const WALL_DISPLAY_INCLUDE = {
  lock: { select: { acquiredAt: true, user: { select: { pseudo: true } } } },
  currentVersion: { include: { author: { select: { pseudo: true } } } },
} satisfies Prisma.WallInclude;

type DisplayWall = Prisma.WallGetPayload<{ include: typeof WALL_DISPLAY_INCLUDE }>;

export function toFloorWall(wall: DisplayWall, zoneCode: string, mediaBaseUrl: string): FloorWall {
  const media = (key: string) => `${mediaBaseUrl}/${key}`;
  const version = wall.currentVersion;
  return {
    id: wall.id,
    code: wall.code,
    zoneCode,
    position: { x: wall.posX, y: wall.posY, z: wall.posZ },
    yaw: wall.yaw,
    widthM: wall.widthM,
    heightM: wall.heightM,
    canvasW: wall.canvasW,
    canvasH: wall.canvasH,
    surface: wall.surface,
    exterior: wall.exterior,
    status: displayStatus(wall.status, wall.lock !== null),
    lockedBy: wall.lock === null ? null : { pseudo: wall.lock.user.pseudo },
    lockedSince: wall.lock?.acquiredAt.toISOString() ?? null,
    currentVersion:
      version === null
        ? null
        : {
            id: version.id,
            title: version.title,
            author: { pseudo: version.author.pseudo },
            likeCount: version.likeCount,
            publishedAt: version.createdAt.toISOString(),
            hidden: version.hidden,
            textures: version.hidden
              ? null
              : {
                  thumb: media(version.thumbKey),
                  medium: media(version.mediumKey),
                  full: media(version.fullKey),
                },
          },
  };
}

export async function getFloor(
  db: Database,
  ref: number | string,
  index: number,
  mediaBaseUrl: string,
): Promise<FloorResponse> {
  const building = await findBuilding(db, ref);
  const floor = await db.floor.findUnique({
    where: { buildingId_index: { buildingId: building.id, index } },
    include: {
      zones: {
        orderBy: { code: 'asc' },
        include: {
          walls: { orderBy: { code: 'asc' }, include: WALL_DISPLAY_INCLUDE },
        },
      },
    },
  });
  if (floor === null) {
    throw new AppError(404, 'NOT_FOUND', `L’étage ${String(index)} n’existe pas dans ce bâtiment.`);
  }

  const walls: FloorWall[] = floor.zones.flatMap((zone) =>
    zone.walls.map((wall) => toFloorWall(wall, zone.code, mediaBaseUrl)),
  );

  // Le décor se recalcule depuis la graine ; les murs, eux, viennent toujours de la base.
  const decorSource = generatedFloor(building.seed, index);
  return {
    buildingId: building.id,
    index: floor.index,
    code: floorCode(floor.index),
    name: floor.name || floorName(floor.index),
    elevation: floor.index * BUILDING_CONFIG.floorHeight,
    zones: floor.zones.map((zone) => ({
      code: zone.code,
      kind: zoneKindSchema.parse(zone.kind),
      bounds: rectSchema.parse(zone.bounds) satisfies Rect,
    })),
    structure: decorSource?.structure ?? [],
    decor: decorSource?.decor ?? [],
    walls,
  };
}

export async function getWallByCode(
  db: Database,
  code: string,
  mediaBaseUrl: string,
): Promise<WallDetailResponse> {
  const wall = await db.wall.findUnique({
    where: { code },
    include: {
      ...WALL_DISPLAY_INCLUDE,
      zone: { include: { floor: { include: { building: true } } } },
    },
  });
  if (wall === null) {
    throw new AppError(404, 'NOT_FOUND', `Le mur ${code} n’existe pas.`);
  }
  const { floor } = wall.zone;
  return {
    buildingId: floor.building.id,
    buildingSlug: floor.building.slug,
    floorIndex: floor.index,
    floorName: floor.name,
    wall: toFloorWall(wall, wall.zone.code, mediaBaseUrl),
  };
}

/**
 * Enveloppe extérieure : tous les murs extérieurs (façades et toit) en une requête,
 * plus les fenêtres et les volumes du toit recalculés depuis la graine.
 */
export async function getExterior(
  db: Database,
  ref: number | string,
  mediaBaseUrl: string,
): Promise<ExteriorResponse> {
  const building = await findBuilding(db, ref);
  const walls = await db.wall.findMany({
    where: { exterior: true, zone: { floor: { buildingId: building.id } } },
    orderBy: { code: 'asc' },
    include: { ...WALL_DISPLAY_INCLUDE, zone: { select: { code: true } } },
  });
  const generated = generatedBuilding(building.seed);
  const roof = generated.floors.at(-1);
  return {
    buildingId: building.id,
    levels: generated.floors.map((floor) => ({ index: floor.index, elevation: floor.elevation })),
    walls: walls.map((wall) => toFloorWall(wall, wall.zone.code, mediaBaseUrl)),
    windows: generated.floors.flatMap((floor) =>
      floor.decor.filter((decor) => decor.kind === 'window'),
    ),
    roofStructure: roof?.structure ?? [],
  };
}
