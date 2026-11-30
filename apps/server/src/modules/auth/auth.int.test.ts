import { apiErrorSchema, authResponseSchema, meResponseSchema } from '@opengraffiti/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY, HOUR, MINUTE } from '../../lib/clock.js';
import { type TestApp, createTestApp, sessionCookie, tokenFromLink } from '../../test/app.js';
import { createTestDatabase, resetDatabase } from '../../test/db.js';

const PASSWORD = 'béton brut sous la lune';
const account = { pseudo: 'Street_Nacre', email: 'nacre@exemple.test', password: PASSWORD };

describe('authentification', () => {
  const db = createTestDatabase();
  let t: TestApp;

  beforeEach(async () => {
    await resetDatabase(db);
    t = await createTestApp(db);
  });

  afterEach(async () => {
    await t.app.close();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const errorCode = (body: unknown) => apiErrorSchema.parse(body).error.code;

  async function register(body = account) {
    const res = await t.request('POST', '/api/v1/auth/register', body);
    expect(res.statusCode, res.body).toBe(201);
    return { res, cookie: sessionCookie(res) };
  }

  async function me(cookie?: string) {
    return meResponseSchema.parse((await t.request('GET', '/api/v1/me', undefined, cookie)).json())
      .user;
  }

  describe('inscription', () => {
    it('crée le compte, ouvre une session et envoie le lien de vérification', async () => {
      const { res, cookie } = await register();
      const { user } = authResponseSchema.parse(res.json());
      expect(user).toMatchObject({ pseudo: 'Street_Nacre', emailVerified: false, role: 'USER' });

      const set = res.cookies.find((c) => c.name === 'og_session');
      expect(set).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
      expect((await me(cookie))?.pseudo).toBe('Street_Nacre');

      const stored = await db.user.findUniqueOrThrow({ where: { pseudoLower: 'street_nacre' } });
      expect(stored.passwordHash.startsWith('$argon2id$')).toBe(true);
      expect(stored.passwordHash).not.toContain(PASSWORD);
      // Seule l'empreinte du jeton de session est stockée.
      const session = await db.session.findFirstOrThrow({ where: { userId: stored.id } });
      expect(cookie).not.toContain(session.id);

      expect(t.mailer.lastLinkTo(account.email)).toMatch(
        /^http:\/\/localhost:5173\/verifier-email\?jeton=/,
      );
    });

    it('refuse un pseudo déjà pris, sans tenir compte de la casse', async () => {
      await register();
      const res = await t.request('POST', '/api/v1/auth/register', {
        ...account,
        pseudo: 'street_NACRE',
        email: 'autre@exemple.test',
      });
      expect(res.statusCode).toBe(409);
      expect(errorCode(res.json())).toBe('PSEUDO_TAKEN');
    });

    it('refuse un email déjà utilisé, même écrit différemment', async () => {
      await register();
      const res = await t.request('POST', '/api/v1/auth/register', {
        ...account,
        pseudo: 'autre_pseudo',
        email: ' NACRE@Exemple.test ',
      });
      expect(res.statusCode).toBe(409);
      expect(errorCode(res.json())).toBe('EMAIL_TAKEN');
    });

    it('refuse les pseudos réservés et les mots de passe faibles', async () => {
      const reserved = await t.request('POST', '/api/v1/auth/register', {
        ...account,
        pseudo: 'Admin',
      });
      expect(reserved.statusCode).toBe(400);
      expect(errorCode(reserved.json())).toBe('VALIDATION_FAILED');

      const weak = await t.request('POST', '/api/v1/auth/register', {
        ...account,
        password: 'Motdepasse2026!',
      });
      expect(weak.statusCode).toBe(400);
      expect(errorCode(weak.json())).toBe('WEAK_PASSWORD');
      expect(await db.user.count()).toBe(0);
    });

    it('ne crée qu’un compte sur deux inscriptions simultanées identiques', async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, () => t.request('POST', '/api/v1/auth/register', account)),
      );
      expect(results.filter((r) => r.statusCode === 201)).toHaveLength(1);
      expect(results.filter((r) => r.statusCode === 409)).toHaveLength(4);
      expect(await db.user.count()).toBe(1);
    });
  });

  describe('connexion et sessions', () => {
    it('connecte par pseudo ou par email et renouvelle la session', async () => {
      const { cookie: first } = await register();
      const byPseudo = await t.request(
        'POST',
        '/api/v1/auth/login',
        { login: 'STREET_nacre', password: PASSWORD },
        first,
      );
      expect(byPseudo.statusCode).toBe(200);
      const second = sessionCookie(byPseudo);
      expect(second).not.toBe(first);
      // Rotation : l'ancienne session n'est plus valide.
      expect(await me(first)).toBeNull();
      expect((await me(second))?.pseudo).toBe('Street_Nacre');

      const byEmail = await t.request('POST', '/api/v1/auth/login', {
        login: 'Nacre@Exemple.test',
        password: PASSWORD,
      });
      expect(byEmail.statusCode).toBe(200);
    });

    it('répond le même message pour un compte inconnu ou un mauvais mot de passe', async () => {
      await register();
      const wrong = await t.request('POST', '/api/v1/auth/login', {
        login: 'street_nacre',
        password: 'mauvais mot de passe',
      });
      const unknown = await t.request('POST', '/api/v1/auth/login', {
        login: 'inconnu',
        password: PASSWORD,
      });
      expect(wrong.statusCode).toBe(401);
      expect(unknown.statusCode).toBe(401);
      expect(wrong.json()).toEqual(unknown.json());
      expect(errorCode(wrong.json())).toBe('INVALID_CREDENTIALS');
    });

    it('bloque la connexion et les sessions d’un compte banni', async () => {
      const { cookie } = await register();
      await db.user.update({
        where: { pseudoLower: 'street_nacre' },
        data: { bannedUntil: new Date(t.clock.now().getTime() + 7 * DAY) },
      });
      const login = await t.request('POST', '/api/v1/auth/login', {
        login: 'street_nacre',
        password: PASSWORD,
      });
      expect(login.statusCode).toBe(403);
      expect(errorCode(login.json())).toBe('ACCOUNT_BANNED');
      const resend = await t.request('POST', '/api/v1/auth/resend-verification', {}, cookie);
      expect(errorCode(resend.json())).toBe('ACCOUNT_BANNED');
    });

    it('déconnecte la session courante', async () => {
      const { cookie } = await register();
      const res = await t.request('POST', '/api/v1/auth/logout', {}, cookie);
      expect(res.statusCode).toBe(204);
      expect(res.cookies.find((c) => c.name === 'og_session')?.value).toBe('');
      expect(await me(cookie)).toBeNull();
    });

    it('déconnecte toutes les sessions de l’utilisateur', async () => {
      const { cookie } = await register();
      const other = sessionCookie(
        await t.request('POST', '/api/v1/auth/login', {
          login: 'street_nacre',
          password: PASSWORD,
        }),
      );
      expect((await t.request('POST', '/api/v1/auth/logout-all', {}, other)).statusCode).toBe(204);
      expect(await me(cookie)).toBeNull();
      expect(await me(other)).toBeNull();
      expect(await db.session.count()).toBe(0);
    });

    it('prolonge la session à l’usage et l’expire après 30 jours sans visite', async () => {
      const { cookie } = await register();
      const initial = await db.session.findFirstOrThrow();

      t.clock.advance(20 * DAY);
      expect(await me(cookie)).not.toBeNull();
      const slid = await db.session.findFirstOrThrow();
      expect(slid.expiresAt.getTime()).toBe(initial.expiresAt.getTime() + 20 * DAY);

      t.clock.advance(30 * DAY + MINUTE);
      expect(await me(cookie)).toBeNull();
      expect(await db.session.count()).toBe(0);
    });

    it('exige d’être connecté pour les actions de compte', async () => {
      const res = await t.request('POST', '/api/v1/auth/logout-all', {});
      expect(res.statusCode).toBe(401);
      expect(errorCode(res.json())).toBe('UNAUTHORIZED');
    });
  });

  describe('vérification de l’email', () => {
    it('valide l’email une seule fois', async () => {
      const { cookie } = await register();
      const token = tokenFromLink(t.mailer.lastLinkTo(account.email));

      expect((await t.request('POST', '/api/v1/auth/verify-email', { token })).statusCode).toBe(
        204,
      );
      expect((await me(cookie))?.emailVerified).toBe(true);

      const again = await t.request('POST', '/api/v1/auth/verify-email', { token });
      expect(again.statusCode).toBe(400);
      expect(errorCode(again.json())).toBe('TOKEN_INVALID');
    });

    it('refuse un lien expiré après 24 heures', async () => {
      await register();
      const token = tokenFromLink(t.mailer.lastLinkTo(account.email));
      t.clock.advance(24 * HOUR + MINUTE);
      expect((await t.request('POST', '/api/v1/auth/verify-email', { token })).statusCode).toBe(
        400,
      );
    });

    it('invalide l’ancien lien quand un nouveau est demandé', async () => {
      const { cookie } = await register();
      const oldToken = tokenFromLink(t.mailer.lastLinkTo(account.email));
      expect(
        (await t.request('POST', '/api/v1/auth/resend-verification', {}, cookie)).statusCode,
      ).toBe(204);
      const newToken = tokenFromLink(t.mailer.lastLinkTo(account.email));
      expect(newToken).not.toBe(oldToken);
      expect(
        (await t.request('POST', '/api/v1/auth/verify-email', { token: oldToken })).statusCode,
      ).toBe(400);
      expect(
        (await t.request('POST', '/api/v1/auth/verify-email', { token: newToken })).statusCode,
      ).toBe(204);
    });
  });

  describe('mot de passe oublié', () => {
    it('ne révèle pas si une adresse a un compte', async () => {
      await register();
      const known = await t.request('POST', '/api/v1/auth/forgot-password', {
        email: account.email,
      });
      const unknown = await t.request('POST', '/api/v1/auth/forgot-password', {
        email: 'personne@exemple.test',
      });
      expect(known.statusCode).toBe(204);
      expect(unknown.statusCode).toBe(204);
      expect(t.mailer.sent.filter((m) => m.to === 'personne@exemple.test')).toHaveLength(0);
    });

    it('change le mot de passe, ferme toutes les sessions et ne sert qu’une fois', async () => {
      const { cookie } = await register();
      await t.request('POST', '/api/v1/auth/forgot-password', { email: account.email });
      const token = tokenFromLink(t.mailer.lastLinkTo(account.email));
      const newPassword = 'nouvelle phrase pour la friche';

      // Un mot de passe faible est refusé sans griller le lien.
      const weak = await t.request('POST', '/api/v1/auth/reset-password', {
        token,
        password: 'azertyuiop',
      });
      expect(errorCode(weak.json())).toBe('WEAK_PASSWORD');

      const ok = await t.request('POST', '/api/v1/auth/reset-password', {
        token,
        password: newPassword,
      });
      expect(ok.statusCode).toBe(204);
      expect(await me(cookie)).toBeNull();

      const oldLogin = await t.request('POST', '/api/v1/auth/login', {
        login: 'street_nacre',
        password: PASSWORD,
      });
      expect(oldLogin.statusCode).toBe(401);
      const newLogin = await t.request('POST', '/api/v1/auth/login', {
        login: 'street_nacre',
        password: newPassword,
      });
      expect(newLogin.statusCode).toBe(200);
      expect(authResponseSchema.parse(newLogin.json()).user.emailVerified).toBe(true);

      const reuse = await t.request('POST', '/api/v1/auth/reset-password', {
        token,
        password: 'encore une autre phrase',
      });
      expect(errorCode(reuse.json())).toBe('TOKEN_INVALID');
    });

    it('refuse un lien de plus d’une heure', async () => {
      await register();
      await t.request('POST', '/api/v1/auth/forgot-password', { email: account.email });
      const token = tokenFromLink(t.mailer.lastLinkTo(account.email));
      t.clock.advance(HOUR + MINUTE);
      const res = await t.request('POST', '/api/v1/auth/reset-password', {
        token,
        password: 'nouvelle phrase pour la friche',
      });
      expect(errorCode(res.json())).toBe('TOKEN_INVALID');
    });
  });

  describe('protections', () => {
    it('refuse une requête mutante venant d’une autre origine', async () => {
      const foreign = await t.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { origin: 'https://site-malveillant.example' },
        payload: { login: 'x', password: 'y' },
      });
      expect(foreign.statusCode).toBe(403);
      expect(errorCode(foreign.json())).toBe('ORIGIN_REJECTED');

      const none = await t.app.inject({ method: 'POST', url: '/api/v1/auth/logout' });
      expect(none.statusCode).toBe(403);

      const viaReferer = await t.app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { referer: `${t.env.WEB_ORIGIN}/batiment` },
      });
      expect(viaReferer.statusCode).toBe(204);
    });

    it('limite les tentatives de connexion à 5 par minute', async () => {
      const limited = await createTestApp(db, { RATE_LIMIT_ENABLED: true });
      try {
        const attempts = [];
        for (let i = 0; i < 6; i++) {
          attempts.push(
            await limited.request('POST', '/api/v1/auth/login', { login: 'x', password: 'y' }),
          );
        }
        expect(attempts.slice(0, 5).every((r) => r.statusCode === 401)).toBe(true);
        expect(attempts[5]?.statusCode).toBe(429);
        expect(errorCode(attempts[5]?.json())).toBe('RATE_LIMITED');
      } finally {
        await limited.app.close();
      }
    });
  });
});
