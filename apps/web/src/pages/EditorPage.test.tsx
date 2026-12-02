import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { anonymous, mockApi, renderAt, userPayload } from '../test/render';

/** Connexion temps réel simulée : déconnectée (heartbeat par l'API), événements déclenchables. */
const fakeSocket = vi.hoisted(() => {
  const handlers = new Map<string, (payload: unknown) => void>();
  return {
    connected: false,
    on: (event: string, handler: (payload: unknown) => void) => {
      handlers.set(event, handler);
    },
    off: (event: string) => {
      handlers.delete(event);
    },
    emit: () => undefined,
    io: { on: () => undefined, off: () => undefined },
    trigger: (event: string, payload: unknown) => {
      handlers.get(event)?.(payload);
    },
    listens: (event: string) => handlers.has(event),
  };
});

vi.mock('../realtime/socket', () => ({
  getSocket: () => fakeSocket,
  reconnectSocket: () => undefined,
}));

const CODE = 'B1-F07-Z03-W12';
const verified = () => Response.json({ user: { ...userPayload, emailVerified: true } });
const grant = (resumed: boolean) =>
  Response.json({
    wallCode: CODE,
    token: 'a'.repeat(43),
    version: 3,
    state: 'EDITING',
    leaseExpiresAt: '2026-06-01T10:01:30.000Z',
    resumed,
  });
const error = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message, details: {} } }, { status });

describe('EditorPage', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('demande de se connecter avant de peindre', async () => {
    mockApi({ 'GET /me': anonymous });
    renderAt(`/mur/${CODE}/peindre`);
    expect(await screen.findByText('Connecte-toi pour peindre ce mur.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute(
      'href',
      `/connexion?retour=/mur/${CODE}/peindre`,
    );
  });

  it('exige un email vérifié', async () => {
    mockApi({ 'GET /me': () => Response.json({ user: userPayload }) });
    renderAt(`/mur/${CODE}/peindre`);
    expect(await screen.findByText(/Confirme ton adresse email/)).toBeInTheDocument();
  });

  it('réserve le mur à l’ouverture et envoie un heartbeat', async () => {
    const calls = mockApi({
      'GET /me': verified,
      [`POST /walls/${CODE}/lock`]: () => grant(false),
      [`POST /walls/${CODE}/lock/heartbeat`]: () =>
        Response.json({ leaseExpiresAt: '2026-06-01T10:03:00.000Z' }),
    });
    renderAt(`/mur/${CODE}/peindre`);
    expect(await screen.findByText('Mur réservé')).toBeInTheDocument();
    const lockCall = calls.find((c) => c.path === `/walls/${CODE}/lock`);
    expect(lockCall?.body).toEqual({
      editSessionId: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
    });
    await waitFor(() => {
      expect(calls.some((c) => c.path === `/walls/${CODE}/lock/heartbeat`)).toBe(true);
    });
  });

  it('ouvre l’éditeur sur un brouillon vierge, enregistré', async () => {
    mockApi({
      'GET /me': verified,
      [`POST /walls/${CODE}/lock`]: () => grant(false),
      [`POST /walls/${CODE}/lock/heartbeat`]: () =>
        Response.json({ leaseExpiresAt: '2026-06-01T10:03:00.000Z' }),
      [`GET /walls/${CODE}`]: () =>
        Response.json({
          buildingId: 1,
          buildingSlug: 'vertigo',
          floorIndex: 7,
          floorName: '7e étage',
          wall: {
            id: 1,
            code: CODE,
            zoneCode: 'Z03',
            position: { x: 0, y: 0, z: 0 },
            yaw: 0,
            widthM: 1,
            heightM: 1,
            canvasW: 64,
            canvasH: 48,
            surface: 'BRICK',
            exterior: false,
            status: 'in_progress',
            lockedBy: { pseudo: 'street_nacre' },
            lockedSince: null,
            currentVersion: null,
          },
        }),
      [`GET /walls/${CODE}/draft`]: () => Response.json({ draft: null }),
    });
    renderAt(`/mur/${CODE}/peindre`);
    expect(await screen.findByRole('img', { name: 'Toile du mur' })).toBeInTheDocument();
    expect(screen.getByText('Enregistré')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Outils' })).toBeInTheDocument();
  });

  it('explique pourquoi un mur pris par quelqu’un d’autre ne peut pas être ouvert', async () => {
    mockApi({
      'GET /me': verified,
      [`POST /walls/${CODE}/lock`]: () =>
        error(409, 'WALL_LOCKED', 'Ce mur est en cours de peinture par bleu_rade.'),
    });
    renderAt(`/mur/${CODE}/peindre`);
    expect(
      await screen.findByText('Ce mur est en cours de peinture par bleu_rade.'),
    ).toBeInTheDocument();
  });

  it('propose de reprendre un mur ouvert dans un autre onglet', async () => {
    const calls = mockApi({
      'GET /me': verified,
      [`POST /walls/${CODE}/lock`]: () =>
        error(409, 'LOCK_HELD_ELSEWHERE', 'Déjà ouvert ailleurs.'),
      [`POST /walls/${CODE}/lock/takeover`]: () => grant(true),
      [`POST /walls/${CODE}/lock/heartbeat`]: () =>
        Response.json({ leaseExpiresAt: '2026-06-01T10:03:00.000Z' }),
    });
    renderAt(`/mur/${CODE}/peindre`);
    fireEvent.click(await screen.findByRole('button', { name: 'Reprendre ici' }));
    expect(await screen.findByText('Mur repris')).toBeInTheDocument();
    expect(calls.some((c) => c.path === `/walls/${CODE}/lock/takeover`)).toBe(true);
  });

  it('passe en lecture seule quand le verrou est révoqué', async () => {
    mockApi({
      'GET /me': verified,
      [`POST /walls/${CODE}/lock`]: () => grant(false),
      [`POST /walls/${CODE}/lock/heartbeat`]: () =>
        Response.json({ leaseExpiresAt: '2026-06-01T10:03:00.000Z' }),
    });
    renderAt(`/mur/${CODE}/peindre`);
    await screen.findByText('Mur réservé');
    // L'abonnement se fait dans un effet, juste après l'affichage : on attend qu'il soit en place.
    await waitFor(() => {
      expect(fakeSocket.listens('lock:revoked')).toBe(true);
    });
    fakeSocket.trigger('lock:revoked', { wallCode: CODE, reason: 'takeover' });
    expect(await screen.findByText(/Cet onglet passe en lecture seule/)).toBeInTheDocument();
  });

  it('abandonne le mur après confirmation', async () => {
    const calls = mockApi({
      'GET /me': verified,
      [`POST /walls/${CODE}/lock`]: () => grant(false),
      [`POST /walls/${CODE}/lock/heartbeat`]: () =>
        Response.json({ leaseExpiresAt: '2026-06-01T10:03:00.000Z' }),
      [`DELETE /walls/${CODE}/lock`]: () => new Response(null, { status: 204 }),
    });
    const router = renderAt(`/mur/${CODE}/peindre`);
    fireEvent.click(await screen.findByRole('button', { name: 'Abandonner' }));
    expect(screen.getByText('Abandonner ce mur ?')).toBeInTheDocument();
    const confirm = screen.getAllByRole('button', { name: 'Abandonner' }).at(-1);
    if (confirm === undefined) throw new Error('Bouton de confirmation introuvable');
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/mur/${CODE}`);
    });
    expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ token: 'a'.repeat(43) });
  });
});
