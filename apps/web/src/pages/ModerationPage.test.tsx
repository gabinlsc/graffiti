import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReportForm } from '../social/ReportForm';
import { mockApi, renderAt, userPayload } from '../test/render';

const asRole = (role: string) => () =>
  Response.json({ user: { ...userPayload, pseudo: 'modo', emailVerified: true, role } });

const item = {
  versionId: 'v1abcdefghij',
  wallCode: 'B1-F02-Z01-W04',
  floorIndex: 2,
  title: 'Tag douteux',
  author: { pseudo: 'vandale' },
  publishedAt: '2026-06-01T10:00:00.000Z',
  hidden: true,
  thumb: '/media/t.webp',
  medium: '/media/m.webp',
  reportCount: 3,
  reasons: { HATE: 2, SPAM: 1 },
  comments: ['Insulte en gros'],
  firstReportedAt: '2026-06-02T10:00:00.000Z',
};

const account = {
  pseudo: 'vandale',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00.000Z',
  bannedUntil: null,
  banReason: null,
  publishedCount: 2,
  hiddenCount: 1,
};

describe('modération', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refuse la page aux graffeurs', async () => {
    mockApi({ 'GET /me': asRole('USER') });
    renderAt('/moderation');
    expect(await screen.findByText(/réservée à l’équipe de modération/)).toBeInTheDocument();
  });

  it('affiche la file et transmet la décision avec son motif', async () => {
    const calls = mockApi({
      'GET /me': asRole('MODERATOR'),
      'GET /moderation/queue': () => Response.json({ items: [item] }),
      'POST /moderation/graffs/v1abcdefghij/decision': () => new Response(null, { status: 204 }),
    });
    renderAt('/moderation');
    expect(await screen.findByText('Tag douteux')).toBeInTheDocument();
    expect(
      screen.getByText(/Haine ou harcèlement \(2\), Publicité ou spam \(1\)/),
    ).toBeInTheDocument();
    expect(screen.getByText('« Insulte en gros »')).toBeInTheDocument();
    // Pas de journal pour un modérateur.
    expect(screen.queryByRole('tab', { name: 'Journal' })).toBeNull();

    const confirm = screen.getByRole('button', { name: 'Confirmer le masquage' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Motif (Confirmer le masquage)'), {
      target: { value: 'Propos haineux' },
    });
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        action: 'hide',
        note: 'Propos haineux',
      });
    });
  });

  it('suspend un compte et laisse l’administrateur changer un rôle', async () => {
    const calls = mockApi({
      'GET /me': asRole('ADMIN'),
      'GET /moderation/queue': () => Response.json({ items: [] }),
      'GET /moderation/users?q=': () => Response.json({ users: [account] }),
      'POST /moderation/users/vandale/ban': () => new Response(null, { status: 204 }),
      'PUT /admin/users/vandale/role': () => new Response(null, { status: 204 }),
      'GET /admin/audit': () =>
        Response.json({
          entries: [
            {
              id: 'a1',
              actor: null,
              action: 'graff.auto_hide',
              target: 'graff:v1',
              payload: { openReports: 3 },
              createdAt: '2026-06-02T10:00:00.000Z',
            },
          ],
          next: null,
        }),
    });
    renderAt('/moderation');
    expect(await screen.findByText(/Aucun signalement en attente/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Comptes' }));
    expect(await screen.findByText(/2 graffs, dont 1 masqué/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Durée de la suspension'), {
      target: { value: 'permanent' },
    });
    fireEvent.change(screen.getByLabelText('Motif (Suspendre)'), {
      target: { value: 'Récidive' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Suspendre' }));
    await waitFor(() => {
      expect(calls.find((c) => c.path.endsWith('/ban'))?.body).toEqual({
        days: null,
        reason: 'Récidive',
      });
    });

    fireEvent.change(screen.getByLabelText('Rôle'), { target: { value: 'MODERATOR' } });
    fireEvent.change(screen.getByLabelText('Motif (Changer le rôle)'), {
      target: { value: 'Renfort' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Changer le rôle' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        role: 'MODERATOR',
        note: 'Renfort',
      });
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Journal' }));
    expect(await screen.findByText('Masquage automatique')).toBeInTheDocument();
    expect(screen.getByText('Système')).toBeInTheDocument();
  });

  it('envoie un signalement avec son motif et son commentaire', async () => {
    const calls = mockApi({
      'POST /graffs/v1abcdefghij/report': () => Response.json({ reported: true }, { status: 201 }),
    });
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReportForm versionId="v1abcdefghij" onClose={onClose} />
      </QueryClientProvider>,
    );
    const send = screen.getByRole('button', { name: 'Envoyer' });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Données personnelles'));
    fireEvent.change(screen.getByLabelText('Précisions (facultatif)'), {
      target: { value: '  Mon adresse  ' },
    });
    fireEvent.click(send);
    expect(await screen.findByText(/transmis à la modération/)).toBeInTheDocument();
    expect(calls[0]?.body).toEqual({ reason: 'PERSONAL_DATA', comment: 'Mon adresse' });
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalled();
  });
});
