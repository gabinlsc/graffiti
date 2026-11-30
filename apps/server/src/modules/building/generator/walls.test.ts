import { describe, expect, it } from 'vitest';
import { type FaceTarget, type PhysicalWall, boxFaces, wallFaces, wallStructure } from './walls.js';

const room: FaceTarget = { zoneCode: 'Z03', surface: 'BRICK', exterior: false };
const corridor: FaceTarget = { zoneCode: 'Z01', surface: 'PLASTER', exterior: false };

/** Mur le long de X à z = 0 : la salle au nord (z < 0), le couloir au sud. */
function wall(openings: PhysicalWall['openings'] = []): PhysicalWall {
  return {
    axis: 'x',
    at: 0,
    from: 0,
    to: 10,
    thickness: 0.2,
    baseY: 0,
    height: 3,
    openings,
    material: 'plaster',
  };
}

const lookup = (_x: number, z: number) => (z < 0 ? room : corridor);

describe('wallFaces', () => {
  it('produit une face par côté pour un mur plein', () => {
    const faces = wallFaces(wall(), lookup, []);
    expect(faces).toHaveLength(2);
    const north = faces.find((f) => f.zoneCode === 'Z03');
    expect(north).toMatchObject({ widthM: 10, heightM: 3, yaw: Math.PI });
    expect(north?.position).toEqual({ x: 5, y: 1.5, z: -0.1 });
  });

  it('coupe le mur en deux autour d’une porte, des deux côtés', () => {
    const faces = wallFaces(
      wall([{ from: 4, to: 5, bottom: 0, top: 2.2, kind: 'door' }]),
      lookup,
      [],
    );
    expect(faces).toHaveLength(4);
    expect(faces.filter((f) => f.zoneCode === 'Z01').map((f) => f.widthM)).toEqual([4, 5]);
  });

  it('ignore les morceaux trop étroits et sans zone', () => {
    const faces = wallFaces(
      wall([{ from: 0.5, to: 1.5, bottom: 0, top: 2.2, kind: 'door' }]),
      (x, z) => (z < 0 ? null : x > 0 ? corridor : null),
      [],
    );
    expect(faces).toHaveLength(1);
    expect(faces[0]?.widthM).toBeCloseTo(8.5);
  });

  it('découpe aux limites de zones', () => {
    const left: FaceTarget = { ...room, zoneCode: 'Z04' };
    const faces = wallFaces(wall(), (x, z) => (z > 0 ? corridor : x < 6 ? left : room), [6]);
    expect(faces.filter((f) => f.zoneCode !== 'Z01').map((f) => [f.zoneCode, f.widthM])).toEqual([
      ['Z04', 6],
      ['Z03', 4],
    ]);
  });

  it('découpe les faces trop larges en panneaux égaux', () => {
    const long = { ...wall(), to: 30 };
    const faces = wallFaces(long, lookup, []).filter((f) => f.zoneCode === 'Z03');
    expect(faces).toHaveLength(3);
    expect(faces.every((f) => f.widthM === 10)).toBe(true);
  });
});

describe('wallStructure', () => {
  it('produit les morceaux pleins, le linteau et l’allège', () => {
    const boxes = wallStructure(
      wall([
        { from: 2, to: 3, bottom: 0, top: 2.2, kind: 'door' },
        { from: 6, to: 7.6, bottom: 0.9, top: 2.4, kind: 'window' },
      ]),
    );
    // 3 morceaux pleins + linteau de porte + linteau et allège de fenêtre.
    expect(boxes).toHaveLength(6);
    const volume = boxes.reduce((sum, b) => sum + b.size.x * b.size.y * b.size.z, 0);
    expect(volume).toBeCloseTo((10 * 3 - 1 * 2.2 - 1.6 * 1.5) * 0.2);
  });
});

describe('boxFaces', () => {
  it('produit une face par côté demandé, normale vers l’extérieur', () => {
    const rect = { minX: 0, minZ: 0, maxX: 2, maxZ: 1 };
    const faces = boxFaces(rect, 10, 2, room);
    expect(faces.map((f) => [f.yaw, f.widthM])).toEqual([
      [Math.PI, 2],
      [Math.PI / 2, 1],
      [0, 2],
      [-Math.PI / 2, 1],
    ]);
    expect(faces.every((f) => f.position.y === 11)).toBe(true);
    expect(boxFaces(rect, 0, 2, room, ['north'])).toHaveLength(1);
  });
});
