import {
  BUILDING_CONFIG,
  type Box,
  type Decor,
  ROOF_FLOOR_INDEX,
  type Rect,
  type SurfaceType,
  type WallGeometry,
  type ZoneKind,
  canvasSizeFromMeters,
  floorCode,
  floorName,
} from '@opengraffiti/shared';
import { Rng } from './random.js';
import {
  type FaceTarget,
  type Opening,
  type PhysicalWall,
  type RawFace,
  boxFaces,
  rectContains,
  solidBox,
  wallFaces,
  wallStructure,
} from './walls.js';

export interface GeneratedZone {
  code: string;
  kind: ZoneKind;
  bounds: Rect;
  walls: WallGeometry[];
}

export interface GeneratedFloor {
  index: number;
  code: string;
  name: string;
  elevation: number;
  zones: GeneratedZone[];
  structure: Box[];
  decor: Decor[];
}

export interface GeneratedBuilding {
  number: number;
  slug: string;
  name: string;
  seed: string;
  floors: GeneratedFloor[];
}

const C = BUILDING_CONFIG;
const HALF_W = C.footprint.width / 2;
const HALF_D = C.footprint.depth / 2;
const TE = C.exteriorWallThickness;
const TI = C.interiorWallThickness;
/** Limites intérieures (faces internes des murs de façade). */
const IN_X = HALF_W - TE;
const IN_Z = HALF_D - TE;
/** Faces des murs du couloir côté salles. */
const BAND_Z = C.corridorHalfWidth + TI;

const FOOTPRINT: Rect = { minX: -HALF_W, minZ: -HALF_D, maxX: HALF_W, maxZ: HALF_D };
const STAIRWELL: Rect = { minX: -IN_X, minZ: -IN_Z, maxX: -IN_X + C.stairwellWidth, maxZ: -BAND_Z };
/** Volée d'escalier, contre le mur ouest de la cage : trémie dans la dalle du niveau supérieur. */
const STAIRS: Rect = { minX: -IN_X, minZ: -IN_Z + 0.5, maxX: -IN_X + 3, maxZ: -4.7 };
/** Gaine d'ascenseur (hors service) dans l'angle sud-est de la cage. */
const SHAFT: Rect = {
  minX: STAIRWELL.maxX - 2.2,
  minZ: -BAND_Z - 2.2,
  maxX: STAIRWELL.maxX,
  maxZ: -BAND_Z,
};
/** Portes de la cage et de l'ascenseur, sur le mur nord du couloir. */
const STAIR_DOOR = { from: STAIRWELL.minX + 0.8, to: STAIRWELL.minX + 2 };
const ELEVATOR_DOOR = { from: SHAFT.minX + 0.5, to: SHAFT.minX + 1.7 };

const DOOR_HEIGHT = C.door.height;
const WINDOW_WIDTH = C.window.width;

const ROOM_SURFACES: readonly (readonly [SurfaceType, number])[] = [
  ['CONCRETE', 3],
  ['BRICK', 3],
  ['PLASTER', 3],
  ['TILE', 1],
  ['WOOD_BOARD', 1],
];
const BASEMENT_SURFACES: readonly (readonly [SurfaceType, number])[] = [
  ['CONCRETE', 3],
  ['BRICK', 2],
];

interface ZoneDef {
  code: string;
  kind: ZoneKind;
  bounds: Rect;
  target: FaceTarget;
}

function zoneCode(n: number): string {
  return `Z${String(n).padStart(2, '0')}`;
}

function door(center: number, width: number, height: number = DOOR_HEIGHT): Opening {
  return { from: center - width / 2, to: center + width / 2, bottom: 0, top: height, kind: 'door' };
}

function window(center: number): Opening {
  return {
    from: center - WINDOW_WIDTH / 2,
    to: center + WINDOW_WIDTH / 2,
    bottom: C.window.sill,
    top: C.window.top,
    kind: 'window',
  };
}

/**
 * Assemble un niveau : zones, murs physiques, volumes et faces supplémentaires.
 * `finish()` calcule les faces peignables et les numérote.
 */
class FloorBuilder {
  readonly zones: ZoneDef[] = [];
  readonly obstacles: Rect[] = [];
  readonly walls: PhysicalWall[] = [];
  readonly structure: Box[] = [];
  readonly extraFaces: RawFace[] = [];
  readonly decor: Decor[] = [];
  facade: FaceTarget | null = null;
  /** Z00 est réservé à la façade ; les autres zones sont numérotées à partir de Z01. */
  private nextZone = 1;

  constructor(
    readonly index: number,
    readonly baseY: number,
  ) {}

  addZone(kind: ZoneKind, bounds: Rect, surface: SurfaceType, exterior = false): ZoneDef {
    const zone: ZoneDef = {
      code: zoneCode(this.nextZone++),
      kind,
      bounds,
      target: { zoneCode: '', surface, exterior },
    };
    zone.target.zoneCode = zone.code;
    this.zones.push(zone);
    return zone;
  }

  /** La façade est toujours la zone Z00. */
  setFacade(surface: SurfaceType): ZoneDef {
    const zone: ZoneDef = {
      code: zoneCode(0),
      kind: 'FACADE',
      bounds: FOOTPRINT,
      target: { zoneCode: zoneCode(0), surface, exterior: true },
    };
    this.facade = zone.target;
    this.zones.unshift(zone);
    return zone;
  }

  /** Zone visible depuis un point du plan : façade hors emprise, rien dans un obstacle. */
  private lookup = (x: number, z: number): FaceTarget | null => {
    if (
      !rectContains(FOOTPRINT, x, z) ||
      Math.abs(x) > HALF_W - 1e-6 ||
      Math.abs(z) > HALF_D - 1e-6
    ) {
      return this.facade;
    }
    if (this.obstacles.some((rect) => rectContains(rect, x, z))) return null;
    for (const zone of this.zones) {
      if (zone.kind !== 'FACADE' && rectContains(zone.bounds, x, z)) return zone.target;
    }
    return null;
  };

  finish(
    rng: Rng,
    repaint?: (face: RawFace, rng: Rng) => SurfaceType,
  ): {
    zones: GeneratedZone[];
    structure: Box[];
    decor: Decor[];
  } {
    const rects = [...this.zones.map((zone) => zone.bounds), ...this.obstacles];
    const xBreaks = rects.flatMap((rect) => [rect.minX, rect.maxX]);
    const zBreaks = rects.flatMap((rect) => [rect.minZ, rect.maxZ]);

    const faces = [...this.extraFaces];
    const structure = [...this.structure];
    const decor = [...this.decor];
    for (const wall of this.walls) {
      faces.push(...wallFaces(wall, this.lookup, wall.axis === 'x' ? xBreaks : zBreaks));
      structure.push(...wallStructure(wall));
      for (const opening of wall.openings) {
        if (opening.kind !== 'window') continue;
        const along = (opening.from + opening.to) / 2;
        const y = wall.baseY + (opening.bottom + opening.top) / 2;
        const width = opening.to - opening.from;
        const height = opening.top - opening.bottom;
        decor.push({
          kind: 'window',
          center: wall.axis === 'x' ? { x: along, y, z: wall.at } : { x: wall.at, y, z: along },
          size:
            wall.axis === 'x' ? { x: width, y: height, z: 0.02 } : { x: 0.02, y: height, z: width },
        });
      }
    }

    const zones = this.zones.map((zone): GeneratedZone => {
      const cx = (zone.bounds.minX + zone.bounds.maxX) / 2;
      const cz = (zone.bounds.minZ + zone.bounds.maxZ) / 2;
      // Numérotation stable et lisible : par hauteur, puis en tournant autour du centre de la zone.
      const own = faces
        .filter((face) => face.zoneCode === zone.code)
        .map((face) => ({
          face,
          y: Math.round(face.position.y * 100),
          angle: Math.atan2(face.position.z - cz, face.position.x - cx),
        }))
        .sort((a, b) => a.y - b.y || a.angle - b.angle);
      const zoneRng = rng.fork(`surfaces/${zone.code}`);
      const walls = own.map(({ face }, i): WallGeometry => {
        const widthM = round(face.widthM);
        const heightM = round(face.heightM);
        return {
          code: `B${C.buildingNumber}-${floorCode(this.index)}-${zone.code}-W${String(i + 1).padStart(2, '0')}`,
          position: roundVec(face.position),
          yaw: round(face.yaw, 6),
          widthM,
          heightM,
          canvasW: canvasSizeFromMeters(widthM),
          canvasH: canvasSizeFromMeters(heightM),
          surface: repaint === undefined ? face.surface : repaint(face, zoneRng),
          exterior: face.exterior,
        };
      });
      return { code: zone.code, kind: zone.kind, bounds: roundRect(zone.bounds), walls };
    });

    return { zones, structure: structure.map(roundBox), decor: decor.map(roundDecor) };
  }
}

// ─── Arrondis : la sortie est stable au millimètre près ─────────────────────

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundVec(v: { x: number; y: number; z: number }) {
  return { x: round(v.x), y: round(v.y), z: round(v.z) };
}

function roundRect(r: Rect): Rect {
  return { minX: round(r.minX), minZ: round(r.minZ), maxX: round(r.maxX), maxZ: round(r.maxZ) };
}

function roundBox(b: Box): Box {
  return { center: roundVec(b.center), size: roundVec(b.size), material: b.material };
}

function roundDecor(d: Decor): Decor {
  switch (d.kind) {
    case 'stairs':
      return { ...d, bounds: roundRect(d.bounds), baseY: round(d.baseY), rise: round(d.rise) };
    case 'window':
      return { ...d, center: roundVec(d.center), size: roundVec(d.size) };
    case 'elevator_door':
      return {
        ...d,
        center: roundVec(d.center),
        yaw: round(d.yaw, 6),
        width: round(d.width),
        height: round(d.height),
      };
    case 'light':
      return { ...d, position: roundVec(d.position) };
  }
}

// ─── Éléments communs ───────────────────────────────────────────────────────

/** Répartit une bande en `count` salles séparées par des cloisons, largeur minimale garantie. */
function splitBand(
  rng: Rng,
  start: number,
  end: number,
  count: number,
): { from: number; to: number }[] {
  const available = end - start - (count - 1) * TI;
  const spare = available - count * C.minRoomWidth;
  if (spare < 0) {
    throw new RangeError('Bande trop étroite pour le nombre de salles demandé.');
  }
  const weights = Array.from({ length: count }, () => rng.range(0.6, 1.4));
  const total = weights.reduce((sum, w) => sum + w, 0);
  const rooms: { from: number; to: number }[] = [];
  let cursor = start;
  weights.forEach((weight, i) => {
    const isLast = i === count - 1;
    const to = isLast ? end : round(cursor + C.minRoomWidth + (spare * weight) / total, 2);
    rooms.push({ from: cursor, to });
    cursor = to + TI;
  });
  return rooms;
}

/** Dalle du niveau, percée d'une trémie si un escalier y débouche. */
function slab(baseY: number, hole: Rect | null): Box[] {
  const bottom = baseY - C.slabThickness;
  if (hole === null) return [solidBox(FOOTPRINT, bottom, baseY, 'slab')];
  return [
    solidBox({ ...FOOTPRINT, maxX: hole.minX }, bottom, baseY, 'slab'),
    solidBox({ ...FOOTPRINT, minX: hole.maxX }, bottom, baseY, 'slab'),
    solidBox(
      { minX: hole.minX, maxX: hole.maxX, minZ: FOOTPRINT.minZ, maxZ: hole.minZ },
      bottom,
      baseY,
      'slab',
    ),
    solidBox(
      { minX: hole.minX, maxX: hole.maxX, minZ: hole.maxZ, maxZ: FOOTPRINT.maxZ },
      bottom,
      baseY,
      'slab',
    ),
  ];
}

function exteriorWall(
  axis: 'x' | 'z',
  side: 1 | -1,
  baseY: number,
  height: number,
  openings: Opening[],
  material: Box['material'],
): PhysicalWall {
  const at = side * (axis === 'x' ? HALF_D - TE / 2 : HALF_W - TE / 2);
  // Les murs nord/sud couvrent toute la largeur, les murs est/ouest s'arrêtent entre eux.
  const [from, to] = axis === 'x' ? [-HALF_W, HALF_W] : [-IN_Z, IN_Z];
  return { axis, at, from, to, thickness: TE, baseY, height, openings, material };
}

// ─── Étages courants et sous-sol ────────────────────────────────────────────

function buildStoreyFloor(index: number, rng: Rng, facadeSurface: SurfaceType): GeneratedFloor {
  const baseY = index * C.floorHeight;
  const isBasement = index < 0;
  const isGround = index === 0;
  const floor = new FloorBuilder(index, baseY);
  const height = C.wallHeight;
  const facadeMaterial: Box['material'] = facadeSurface === 'BRICK' ? 'brick' : 'concrete';

  if (!isBasement) floor.setFacade(facadeSurface);

  const corridorSurface = isBasement
    ? 'CONCRETE'
    : rng.weighted<SurfaceType>([
        ['PLASTER', 2],
        ['TILE', 1],
        ['CONCRETE', 1],
      ]);
  floor.addZone(
    'CORRIDOR',
    { minX: -IN_X, minZ: -C.corridorHalfWidth, maxX: IN_X, maxZ: C.corridorHalfWidth },
    corridorSurface,
  );
  floor.addZone('STAIRWELL', STAIRWELL, 'CONCRETE');

  const roomCount = isBasement
    ? rng.int(C.basementRooms.min, C.basementRooms.max)
    : rng.int(C.roomsPerFloor.min, C.roomsPerFloor.max);
  const northCount = Math.floor(roomCount / 2);
  const southCount = roomCount - northCount;
  const northRooms = splitBand(rng, STAIRWELL.maxX + TI, IN_X, northCount);
  const southRooms = splitBand(rng, -IN_X, IN_X, southCount);
  const roomKind: ZoneKind = isBasement ? 'BASEMENT' : 'ROOM';
  const surfaces = isBasement ? BASEMENT_SURFACES : ROOM_SURFACES;

  const north = northRooms.map((r) =>
    floor.addZone(
      roomKind,
      { minX: r.from, minZ: -IN_Z, maxX: r.to, maxZ: -BAND_Z },
      rng.weighted(surfaces),
    ),
  );
  const south = southRooms.map((r) =>
    floor.addZone(
      roomKind,
      { minX: r.from, minZ: BAND_Z, maxX: r.to, maxZ: IN_Z },
      rng.weighted(surfaces),
    ),
  );

  /**
   * Porte placée près d'un angle de la salle, côté choisi au hasard : le bout de mur
   * restant est trop étroit pour être peint, la salle garde un grand pan côté couloir.
   */
  const roomDoor = (bounds: Rect): Opening => {
    const offset = rng.range(0.25, 0.45) + C.door.width / 2;
    const center = rng.chance(0.5) ? bounds.minX + offset : bounds.maxX - offset;
    return door(center, C.door.width);
  };

  // Murs du couloir.
  floor.walls.push({
    axis: 'x',
    at: -(C.corridorHalfWidth + TI / 2),
    from: -IN_X,
    to: IN_X,
    thickness: TI,
    baseY,
    height,
    material: 'plaster',
    openings: [
      door((STAIR_DOOR.from + STAIR_DOOR.to) / 2, STAIR_DOOR.to - STAIR_DOOR.from),
      {
        from: ELEVATOR_DOOR.from,
        to: ELEVATOR_DOOR.to,
        bottom: 0,
        top: DOOR_HEIGHT,
        kind: 'elevator',
      },
      ...north.map((zone) => roomDoor(zone.bounds)),
    ],
  });
  floor.walls.push({
    axis: 'x',
    at: C.corridorHalfWidth + TI / 2,
    from: -IN_X,
    to: IN_X,
    thickness: TI,
    baseY,
    height,
    material: 'plaster',
    openings: south.map((zone) => roomDoor(zone.bounds)),
  });

  // Cloisons : cage d'escalier puis entre salles.
  const partitions: { x: number; minZ: number; maxZ: number }[] = [
    { x: STAIRWELL.maxX + TI / 2, minZ: -IN_Z, maxZ: -BAND_Z },
    ...north.slice(1).map((zone) => ({ x: zone.bounds.minX - TI / 2, minZ: -IN_Z, maxZ: -BAND_Z })),
    ...south.slice(1).map((zone) => ({ x: zone.bounds.minX - TI / 2, minZ: BAND_Z, maxZ: IN_Z })),
  ];
  for (const p of partitions) {
    floor.walls.push({
      axis: 'z',
      at: p.x,
      from: p.minZ,
      to: p.maxZ,
      thickness: TI,
      baseY,
      height,
      material: 'plaster',
      openings: [],
    });
  }

  // Façades : une fenêtre par salle, fenêtres ou entrée aux bouts du couloir.
  const windowsFor = (zones: ZoneDef[]) =>
    isBasement ? [] : zones.map((zone) => window((zone.bounds.minX + zone.bounds.maxX) / 2));
  const eastNorth = north.at(-1);
  const eastSouth = south.at(-1);
  const westSouth = south[0];
  const zCenter = (zone: ZoneDef | undefined) =>
    zone === undefined ? 0 : (zone.bounds.minZ + zone.bounds.maxZ) / 2;
  const corridorEnd = isGround ? door(0, WINDOW_WIDTH, C.window.top) : window(0);

  floor.walls.push(
    exteriorWall('x', -1, baseY, height, windowsFor(north), facadeMaterial),
    exteriorWall('x', 1, baseY, height, windowsFor(south), facadeMaterial),
    exteriorWall(
      'z',
      1,
      baseY,
      height,
      isBasement ? [] : [window(zCenter(eastNorth)), corridorEnd, window(zCenter(eastSouth))],
      facadeMaterial,
    ),
    exteriorWall(
      'z',
      -1,
      baseY,
      height,
      isBasement ? [] : [window(0), window(zCenter(westSouth))],
      facadeMaterial,
    ),
  );

  // Gaine d'ascenseur : volume plein, deux faces peignables côté cage.
  floor.obstacles.push(SHAFT);
  floor.structure.push(solidBox(SHAFT, baseY, baseY + height, 'concrete'));
  const stairwellTarget = floor.zones.find((zone) => zone.kind === 'STAIRWELL')?.target;
  if (stairwellTarget !== undefined) {
    floor.extraFaces.push(...boxFaces(SHAFT, baseY, height, stairwellTarget, ['north', 'west']));
  }
  floor.decor.push({
    kind: 'elevator_door',
    center: {
      x: (ELEVATOR_DOOR.from + ELEVATOR_DOOR.to) / 2,
      y: baseY + DOOR_HEIGHT / 2,
      z: -C.corridorHalfWidth,
    },
    yaw: 0,
    width: ELEVATOR_DOOR.to - ELEVATOR_DOOR.from,
    height: DOOR_HEIGHT,
  });

  floor.structure.push(...slab(baseY, index > C.lowestFloorIndex ? STAIRS : null));
  floor.decor.push({ kind: 'stairs', bounds: STAIRS, baseY, rise: C.floorHeight });

  // Néons du couloir, lampes de chantier dans certaines salles.
  for (let x = -IN_X + 3; x < IN_X; x += 6) {
    floor.decor.push({
      kind: 'light',
      style: 'neon',
      position: { x, y: baseY + height - 0.1, z: 0 },
    });
  }
  for (const zone of [...north, ...south]) {
    if (rng.chance(0.6)) {
      floor.decor.push({
        kind: 'light',
        style: 'work_lamp',
        position: {
          x: rng.range(zone.bounds.minX + 1, zone.bounds.maxX - 1),
          y: baseY + 0.4,
          z: rng.range(zone.bounds.minZ + 1, zone.bounds.maxZ - 1),
        },
      });
    }
  }

  // Au rez-de-chaussée, une partie des panneaux de façade sont des rideaux métalliques.
  const repaint = isGround
    ? (face: RawFace, faceRng: Rng): SurfaceType =>
        face.zoneCode === zoneCode(0) && faceRng.chance(0.4) ? 'METAL_SHUTTER' : face.surface
    : undefined;

  return {
    index,
    code: floorCode(index),
    name: floorName(index),
    elevation: round(baseY),
    ...floor.finish(rng, repaint),
  };
}

// ─── Toit ───────────────────────────────────────────────────────────────────

function buildRoof(rng: Rng, facadeSurface: SurfaceType): GeneratedFloor {
  const index = ROOF_FLOOR_INDEX;
  const baseY = index * C.floorHeight;
  const roofCfg = C.roof;
  const floor = new FloorBuilder(index, baseY);
  const facadeMaterial: Box['material'] = facadeSurface === 'BRICK' ? 'brick' : 'concrete';

  floor.setFacade(facadeSurface);
  const roof = floor.addZone(
    'ROOF',
    { minX: -IN_X, minZ: -IN_Z, maxX: IN_X, maxZ: IN_Z },
    'CONCRETE',
    true,
  );

  // Murets : faces intérieures côté toit, faces extérieures en façade.
  for (const [axis, side] of [
    ['x', -1],
    ['x', 1],
    ['z', 1],
    ['z', -1],
  ] as const) {
    floor.walls.push(exteriorWall(axis, side, baseY, roofCfg.parapetHeight, [], facadeMaterial));
  }

  // Édicule de sortie d'escalier, au-dessus de la cage.
  const stairHouse: Rect = {
    minX: -IN_X,
    minZ: -IN_Z,
    maxX: STAIRWELL.maxX + TI,
    maxZ: -C.corridorHalfWidth,
  };
  floor.obstacles.push(stairHouse);
  const houseTop = baseY + roofCfg.stairHouseHeight;
  floor.walls.push(
    {
      axis: 'z',
      at: STAIRWELL.maxX + TI / 2,
      from: -IN_Z,
      to: -C.corridorHalfWidth,
      thickness: TI,
      baseY,
      height: roofCfg.stairHouseHeight,
      material: 'concrete',
      openings: [],
    },
    {
      axis: 'x',
      at: -(C.corridorHalfWidth + TI / 2),
      from: -IN_X,
      to: STAIRWELL.maxX,
      thickness: TI,
      baseY,
      height: roofCfg.stairHouseHeight,
      material: 'concrete',
      openings: [door((STAIR_DOOR.from + STAIR_DOOR.to) / 2, STAIR_DOOR.to - STAIR_DOOR.from)],
    },
  );
  floor.structure.push(solidBox(stairHouse, houseTop, houseTop + 0.2, 'concrete'));
  floor.structure.push(...slab(baseY, STAIRS));

  // Château d'eau : cuve métallique sur pieds, à l'est.
  const tank = roofCfg.waterTank;
  const tx = rng.range(12, IN_X - tank.size / 2 - 2);
  const tz = rng.range(-5, 5);
  const tankRect: Rect = {
    minX: tx - tank.size / 2,
    minZ: tz - tank.size / 2,
    maxX: tx + tank.size / 2,
    maxZ: tz + tank.size / 2,
  };
  const tankBottom = baseY + tank.legHeight;
  floor.structure.push(solidBox(tankRect, tankBottom, tankBottom + tank.height, 'metal'));
  for (const [lx, lz] of [
    [tankRect.minX, tankRect.minZ],
    [tankRect.maxX - 0.25, tankRect.minZ],
    [tankRect.minX, tankRect.maxZ - 0.25],
    [tankRect.maxX - 0.25, tankRect.maxZ - 0.25],
  ] as const) {
    floor.structure.push(
      solidBox(
        { minX: lx, minZ: lz, maxX: lx + 0.25, maxZ: lz + 0.25 },
        baseY,
        tankBottom,
        'metal',
      ),
    );
  }
  floor.extraFaces.push(
    ...boxFaces(tankRect, tankBottom, tank.height, { ...roof.target, surface: 'METAL_SHUTTER' }),
  );

  // Cheminées d'aération, réparties entre l'édicule et le château d'eau.
  const placed: Rect[] = [];
  const half = roofCfg.chimneySize / 2;
  for (let attempt = 0; placed.length < roofCfg.chimneyCount && attempt < 200; attempt++) {
    const cx = rng.range(stairHouse.maxX + 3, tankRect.minX - 3);
    const cz = rng.range(-IN_Z + 2, IN_Z - 2);
    const rect: Rect = { minX: cx - half, minZ: cz - half, maxX: cx + half, maxZ: cz + half };
    const tooClose = placed.some(
      (other) => Math.abs(other.minX - rect.minX) < 4 && Math.abs(other.minZ - rect.minZ) < 4,
    );
    if (tooClose) continue;
    placed.push(rect);
  }
  for (const rect of placed) {
    floor.obstacles.push(rect);
    floor.structure.push(solidBox(rect, baseY, baseY + roofCfg.chimneyHeight, 'brick'));
    floor.extraFaces.push(
      ...boxFaces(rect, baseY, roofCfg.chimneyHeight, { ...roof.target, surface: 'BRICK' }),
    );
  }

  floor.decor.push({
    kind: 'light',
    style: 'work_lamp',
    position: {
      x: (STAIR_DOOR.from + STAIR_DOOR.to) / 2,
      y: baseY + 2.6,
      z: -C.corridorHalfWidth + 0.3,
    },
  });

  return {
    index,
    code: floorCode(index),
    name: floorName(index),
    elevation: round(baseY),
    ...floor.finish(rng),
  };
}

// ─── Bâtiment complet ───────────────────────────────────────────────────────

/**
 * Génère le bâtiment entier à partir d'une graine.
 * Fonction pure : même graine → même résultat, au millimètre et au mur près.
 */
export function generateBuilding(seed: string): GeneratedBuilding {
  if (seed.trim() === '') {
    throw new RangeError('La graine du bâtiment ne peut pas être vide.');
  }
  const root = new Rng(seed);
  const facadeSurface = root.fork('facade').weighted<SurfaceType>([
    ['BRICK', 2],
    ['CONCRETE', 1],
  ]);

  const floors: GeneratedFloor[] = [];
  for (let index = C.lowestFloorIndex; index < ROOF_FLOOR_INDEX; index++) {
    floors.push(buildStoreyFloor(index, root.fork(`floor/${index}`), facadeSurface));
  }
  floors.push(buildRoof(root.fork('roof'), facadeSurface));

  return { number: C.buildingNumber, slug: C.slug, name: C.name, seed, floors };
}

/** Tous les murs peignables, à plat. */
export function allWalls(building: GeneratedBuilding): WallGeometry[] {
  return building.floors.flatMap((floor) => floor.zones.flatMap((zone) => zone.walls));
}
