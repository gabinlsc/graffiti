import type { FloorWall } from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { formatSince, wallLabel } from './format';

const now = new Date('2026-06-01T12:00:00.000Z');

const base: FloorWall = {
  id: 1,
  code: 'B1-F07-Z03-W12',
  zoneCode: 'Z03',
  position: { x: 0, y: 0, z: 0 },
  yaw: 0,
  widthM: 4,
  heightM: 3.2,
  canvasW: 1024,
  canvasH: 819,
  surface: 'BRICK',
  exterior: false,
  status: 'free',
  lockedBy: null,
  lockedSince: null,
  currentVersion: null,
};

describe('formatSince', () => {
  it('formate les durées en français', () => {
    expect(formatSince('2026-06-01T11:59:40.000Z', now)).toBe("depuis moins d'une minute");
    expect(formatSince('2026-06-01T11:48:00.000Z', now)).toBe('depuis 12 min');
    expect(formatSince('2026-06-01T09:00:00.000Z', now)).toBe('depuis 3 h');
    expect(formatSince('2026-05-29T12:00:00.000Z', now)).toBe('depuis 3 j');
  });
});

describe('wallLabel', () => {
  it('annonce un mur libre', () => {
    expect(wallLabel(base, now)).toBe('Mur libre — Peindre');
  });

  it('annonce un mur en cours avec son auteur', () => {
    const wall = {
      ...base,
      status: 'in_progress' as const,
      lockedBy: { pseudo: 'street_nacre' },
      lockedSince: '2026-06-01T11:48:00.000Z',
    };
    expect(wallLabel(wall, now)).toBe('🔒 En cours par street_nacre — depuis 12 min');
  });

  it('annonce un graff publié ou recouvert', () => {
    const version = {
      id: 'v1',
      title: 'Marée basse',
      author: { pseudo: 'bleu_rade' },
      likeCount: 34,
      publishedAt: '2026-05-01T00:00:00.000Z',
      hidden: false,
      textures: null,
    };
    expect(wallLabel({ ...base, status: 'published', currentVersion: version }, now)).toBe(
      'Marée basse par bleu_rade — ❤ 34',
    );
    expect(
      wallLabel(
        { ...base, status: 'published', currentVersion: { ...version, hidden: true } },
        now,
      ),
    ).toBe('Graff recouvert en attendant la modération');
  });
});
