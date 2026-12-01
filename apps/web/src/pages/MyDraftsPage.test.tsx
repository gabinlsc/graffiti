import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderAt, userPayload } from '../test/render';

const LAYERS = [
  {
    slot: 0,
    name: 'Calque 1',
    visible: true,
    locked: false,
    opacity: 1,
    blend: 'normal',
    sketch: false,
  },
];

describe('MyDraftsPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('liste les brouillons en cours et abandonnés', async () => {
    mockApi({
      'GET /me': () => Response.json({ user: { ...userPayload, emailVerified: true } }),
      'GET /me/drafts': () =>
        Response.json({
          drafts: [
            {
              id: 'd1',
              wallCode: 'B1-F02-Z03-W01',
              status: 'ACTIVE',
              lockVersion: 2,
              strokeCount: 12,
              layers: LAYERS,
              snapshots: [],
              updatedAt: new Date().toISOString(),
              expiresAt: null,
              floorIndex: 2,
              canvasW: 100,
              canvasH: 80,
            },
            {
              id: 'd2',
              wallCode: 'B1-F05-Z04-W02',
              status: 'ABANDONED',
              lockVersion: 1,
              strokeCount: 1,
              layers: LAYERS,
              snapshots: [],
              updatedAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 5 * 3_600_000).toISOString(),
              floorIndex: 5,
              canvasW: 100,
              canvasH: 80,
            },
          ],
        }),
    });
    renderAt('/mes-brouillons');
    expect(await screen.findByText('B1-F02-Z03-W01')).toBeInTheDocument();
    expect(screen.getByText('En cours')).toBeInTheDocument();
    expect(screen.getByText(/Abandonné — supprimé dans 5 h/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reprendre' })).toHaveAttribute(
      'href',
      '/mur/B1-F02-Z03-W01/peindre',
    );
    expect(screen.getAllByRole('button', { name: 'Exporter en PNG' })).toHaveLength(2);
  });
});
