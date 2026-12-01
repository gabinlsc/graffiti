import type { FloorResponse } from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { applyWallStatus } from './useFloorRealtime';

const floor = {
  walls: [
    { code: 'B1-F00-Z01-W01', status: 'free', lockedBy: null, lockedSince: null },
    { code: 'B1-F00-Z01-W02', status: 'free', lockedBy: null, lockedSince: null },
  ],
} as unknown as FloorResponse;

describe('applyWallStatus', () => {
  it('met à jour uniquement le mur concerné', () => {
    const next = applyWallStatus(floor, {
      wallId: 1,
      wallCode: 'B1-F00-Z01-W02',
      floorIndex: 0,
      status: 'in_progress',
      lockedBy: { pseudo: 'alice' },
      since: '2026-06-01T10:00:00.000Z',
    });
    expect(next?.walls[0]).toBe(floor.walls[0]);
    expect(next?.walls[1]).toMatchObject({ status: 'in_progress', lockedBy: { pseudo: 'alice' } });
  });

  it('laisse l’étage intact pour un mur inconnu', () => {
    const next = applyWallStatus(floor, {
      wallId: 9,
      wallCode: 'B1-F00-Z09-W09',
      floorIndex: 0,
      status: 'free',
      lockedBy: null,
      since: null,
    });
    expect(next).toBe(floor);
    expect(
      applyWallStatus(undefined, {
        wallId: 9,
        wallCode: 'x',
        floorIndex: 0,
        status: 'free',
        lockedBy: null,
        since: null,
      }),
    ).toBeUndefined();
  });
});
