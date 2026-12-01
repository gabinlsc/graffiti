import { SURFACE_TYPES } from '@opengraffiti/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorld } from '../world/store';
import { anonymous, mockApi, renderAt } from '../test/render';

const counts = { total: 2, free: 1, inProgress: 0, published: 1 };

const building = {
  id: 1,
  slug: 'vertigo',
  name: 'La Friche Vertigo',
  footprint: { width: 48, depth: 24 },
  floorHeight: 3.5,
  walls: counts,
  floors: [
    { index: 0, code: 'F00', name: 'Rez-de-chaussée', elevation: 0, walls: counts },
    { index: 3, code: 'F03', name: '3ᵉ étage', elevation: 10.5, walls: counts },
  ],
};

function wall(code: string, x: number, published: boolean) {
  return {
    id: x,
    code,
    zoneCode: 'Z01',
    position: { x, y: 12, z: 2 },
    yaw: 0,
    widthM: 4,
    heightM: 3,
    canvasW: 1024,
    canvasH: 768,
    surface: SURFACE_TYPES[0],
    exterior: false,
    status: published ? 'published' : 'free',
    lockedBy: null,
    lockedSince: null,
    currentVersion: published
      ? {
          id: 'v1abcdefghij',
          title: 'Marée basse',
          author: { pseudo: 'bleu_rade' },
          likeCount: 4,
          publishedAt: '2026-06-01T10:00:00.000Z',
          hidden: false,
          textures: { thumb: '/media/t.webp', medium: '/media/m.webp', full: '/media/f.webp' },
        }
      : null,
  };
}

const walls = [wall('B1-F03-Z01-W01', -4, false), wall('B1-F03-Z01-W02', 4, true)];

const floor = {
  buildingId: 1,
  index: 3,
  code: 'F03',
  name: '3ᵉ étage',
  elevation: 10.5,
  zones: [{ code: 'Z01', kind: 'ROOM', bounds: { minX: -10, maxX: 10, minZ: -5, maxZ: 5 } }],
  structure: [],
  decor: [],
  walls,
};

describe('BuildingPage', () => {
  beforeEach(() => {
    useWorld.setState({ floor: 0, selectedCode: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('propose la vue en plan quand WebGL est indisponible, utilisable au clavier', async () => {
    // jsdom n'implémente pas WebGL : c'est exactement le cas d'un appareil sans 3D.
    mockApi({
      'GET /me': anonymous,
      'GET /buildings/vertigo': () => Response.json(building),
      'GET /buildings/vertigo/floors/3': () => Response.json(floor),
      'GET /walls/B1-F03-Z01-W01': () =>
        Response.json({
          buildingId: 1,
          buildingSlug: 'vertigo',
          floorIndex: 3,
          floorName: '3ᵉ étage',
          wall: walls[0],
        }),
    });
    const router = renderAt('/batiment/etage/3');

    expect(await screen.findByRole('heading', { name: 'Plan — 3ᵉ étage' })).toBeInTheDocument();
    expect(screen.getByText(/ne permet pas d’afficher le bâtiment en 3D/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vue 3D' })).toBeNull();
    expect(screen.getByLabelText('Étage')).toHaveValue('3');

    const list = screen.getByRole('list', { name: 'Murs de l’étage' });
    expect(within(list).getByText('Marée basse par bleu_rade — ❤ 4')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Libres' }));
    expect(screen.getByText('1 mur')).toBeInTheDocument();

    // Le mur s'active aussi depuis le plan, au clavier.
    fireEvent.keyDown(screen.getByRole('button', { name: 'B1-F03-Z01-W01, libre' }), {
      key: 'Enter',
    });
    expect(
      await screen.findByRole('complementary', { name: 'Mur B1-F03-Z01-W01' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/mur/B1-F03-Z01-W01');
  });
});
