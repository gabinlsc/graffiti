import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anonymous, mockApi, renderAt } from '../test/render';

describe('HomePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche la version quand le serveur répond', async () => {
    mockApi({
      'GET /me': anonymous,
      'GET /health': () =>
        Response.json({ status: 'ok', version: '0.1.0', uptimeSeconds: 3, database: 'ok' }),
    });
    renderAt('/');
    expect(screen.getByRole('heading', { name: 'OpenGraffiti' })).toBeInTheDocument();
    expect(await screen.findByText(/version 0\.1\.0/)).toBeInTheDocument();
  });

  it('affiche les compteurs de murs et l’entrée du bâtiment', async () => {
    mockApi({
      'GET /me': anonymous,
      'GET /buildings/vertigo': () =>
        Response.json({
          id: 1,
          slug: 'vertigo',
          name: 'La Friche Vertigo',
          footprint: { width: 48, depth: 24 },
          floorHeight: 3.5,
          walls: { total: 1000, free: 551, inProgress: 37, published: 412 },
          floors: [],
        }),
    });
    renderAt('/');
    expect(
      await screen.findByText('412 murs peints · 37 en cours · 551 libres'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entrer' })).toHaveAttribute('href', '/batiment');
  });

  it('signale une maintenance quand la base est indisponible', async () => {
    mockApi({
      'GET /me': anonymous,
      'GET /health': () =>
        Response.json({
          status: 'degraded',
          version: '0.1.0',
          uptimeSeconds: 3,
          database: 'unavailable',
        }),
    });
    renderAt('/');
    expect(await screen.findByText(/maintenance/)).toBeInTheDocument();
  });

  it('signale un serveur injoignable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('réseau'))),
    );
    renderAt('/');
    expect(await screen.findByText(/injoignable/)).toBeInTheDocument();
  });

  it('affiche une page dédiée pour une URL inconnue', async () => {
    mockApi({ 'GET /me': anonymous });
    renderAt('/nulle-part');
    expect(await screen.findByRole('heading', { name: 'Mur introuvable' })).toBeInTheDocument();
  });
});
