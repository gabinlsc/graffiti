import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anonymous, mockApi, renderAt, userPayload } from '../../test/render';

const health = () =>
  Response.json({ status: 'ok', version: '0.1.0', uptimeSeconds: 1, database: 'ok' });

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('pages de compte', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('connecte puis renvoie vers la page demandée', async () => {
    const calls = mockApi({
      'GET /me': anonymous,
      'GET /health': health,
      'POST /auth/login': () => Response.json({ user: userPayload }),
    });
    const router = renderAt('/connexion?retour=/inscription');

    fill('Pseudo ou email', 'street_nacre');
    fill('Mot de passe', 'béton brut sous la lune');
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/inscription');
    });
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      login: 'street_nacre',
      password: 'béton brut sous la lune',
    });
    expect(await screen.findByText('street_nacre')).toBeInTheDocument();
  });

  it('affiche l’erreur du serveur en cas d’identifiants incorrects', async () => {
    mockApi({
      'GET /me': anonymous,
      'POST /auth/login': () =>
        Response.json(
          {
            error: {
              code: 'INVALID_CREDENTIALS',
              message: 'Pseudo, email ou mot de passe incorrect.',
              details: {},
            },
          },
          { status: 401 },
        ),
    });
    renderAt('/connexion');
    fill('Pseudo ou email', 'x');
    fill('Mot de passe', 'y');
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Pseudo, email ou mot de passe incorrect.',
    );
  });

  it('valide l’inscription côté navigateur avant tout envoi', async () => {
    const calls = mockApi({ 'GET /me': anonymous });
    renderAt('/inscription');
    fill('Pseudo', 'ab');
    fill('Email', 'pas-un-email');
    fill('Mot de passe', 'court');
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));

    expect(await screen.findByText(/au moins 3 caractères/)).toBeInTheDocument();
    expect(screen.getByText('Adresse email invalide.')).toBeInTheDocument();
    expect(screen.getByText(/au moins 10 caractères/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('rattache un pseudo déjà pris au bon champ', async () => {
    mockApi({
      'GET /me': anonymous,
      'POST /auth/register': () =>
        Response.json(
          { error: { code: 'PSEUDO_TAKEN', message: 'Ce pseudo est déjà pris.', details: {} } },
          { status: 409 },
        ),
    });
    renderAt('/inscription');
    fill('Pseudo', 'street_nacre');
    fill('Email', 'nacre@exemple.test');
    fill('Mot de passe', 'béton brut sous la lune');
    fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));
    expect(await screen.findByText('Ce pseudo est déjà pris.')).toBeInTheDocument();
    expect(screen.getByLabelText('Pseudo')).toHaveAttribute('aria-invalid', 'true');
  });

  it('confirme l’email une seule fois à l’ouverture du lien', async () => {
    const token = 'a'.repeat(43);
    const calls = mockApi({
      'GET /me': () => Response.json({ user: userPayload }),
      'POST /auth/verify-email': () => new Response(null, { status: 204 }),
    });
    renderAt(`/verifier-email?jeton=${token}`);
    expect(await screen.findByText(/C’est confirmé/)).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toEqual({ token });
  });

  it('signale un lien de vérification incomplet', async () => {
    mockApi({ 'GET /me': anonymous });
    renderAt('/verifier-email?jeton=court');
    expect(await screen.findByText(/Ce lien est incomplet/)).toBeInTheDocument();
  });

  it('propose de renvoyer le lien à un utilisateur non vérifié', async () => {
    const calls = mockApi({
      'GET /me': () => Response.json({ user: userPayload }),
      'GET /health': health,
      'POST /auth/resend-verification': () => new Response(null, { status: 204 }),
    });
    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Renvoyer le lien' }));
    expect(await screen.findByText('Nouveau lien envoyé.')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/auth/resend-verification')).toBe(true);
  });
});
