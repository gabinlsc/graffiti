import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anonymous, mockApi, renderAt, userPayload } from '../test/render';

const card = (id: string, title: string, likes: number) => ({
  id,
  wallCode: `B1-F07-Z03-W${id.padStart(2, '0')}`,
  floorIndex: 7,
  title,
  author: { pseudo: 'bleu_rade' },
  likeCount: likes,
  publishedAt: '2026-06-01T10:00:00.000Z',
  thumb: '/media/t.webp',
  medium: '/media/m.webp',
});

describe('pages sociales', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('explore les derniers graffs puis les plus aimés de la semaine', async () => {
    mockApi({
      'GET /me': anonymous,
      'GET /explore/latest': () =>
        Response.json({ graffs: [card('1', 'Marée basse', 3), card('2', 'Néons', 0)] }),
      'GET /explore/top': () => Response.json({ graffs: [card('2', 'Néons', 9)] }),
    });
    renderAt('/explorer');
    expect(await screen.findByText('Marée basse')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Marée basse/ })).toHaveAttribute(
      'href',
      '/mur/B1-F07-Z03-W01',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Les plus aimés de la semaine' }));
    expect(await screen.findByText(/❤ 9/)).toBeInTheDocument();
  });

  it('envoie vers un mur libre au hasard', async () => {
    mockApi({
      'GET /me': anonymous,
      'GET /explore/latest': () => Response.json({ graffs: [] }),
      'GET /explore/random-free-wall': () =>
        Response.json({ wallCode: 'B1-F03-Z05-W02', floorIndex: 3 }),
    });
    const router = renderAt('/explorer');
    expect(await screen.findByText(/à toi de jouer/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trouve-moi un mur' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mur/B1-F03-Z05-W02');
    });
  });

  it('affiche un profil et permet à son propriétaire de modifier sa bio', async () => {
    const calls = mockApi({
      'GET /me': () =>
        Response.json({ user: { ...userPayload, pseudo: 'bleu_rade', emailVerified: true } }),
      'GET /users/bleu_rade': () =>
        Response.json({
          pseudo: 'bleu_rade',
          bio: null,
          memberSince: '2026-01-01T00:00:00.000Z',
          totalLikes: 12,
          graffs: [card('1', 'Marée basse', 12)],
        }),
      'PATCH /me': () => new Response(null, { status: 204 }),
    });
    renderAt('/graffeur/bleu_rade');
    expect(await screen.findByRole('heading', { name: 'bleu_rade' })).toBeInTheDocument();
    expect(screen.getByText(/1 mur peint · ❤ 12/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Modifier' }));
    fireEvent.change(screen.getByLabelText('Bio'), { target: { value: 'Bombe à la main.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ bio: 'Bombe à la main.' });
    });
  });

  it('signale un graffeur inconnu', async () => {
    mockApi({ 'GET /me': anonymous });
    renderAt('/graffeur/personne');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
