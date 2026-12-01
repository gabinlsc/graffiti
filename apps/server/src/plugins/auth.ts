import cookie from '@fastify/cookie';
import { PERMANENT_BAN_UNTIL, type Role } from '@opengraffiti/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import type { Clock } from '../lib/clock.js';
import { SESSION_TTL_MS, type SessionService } from '../modules/auth/sessions.js';
import { AppError } from './errors.js';

export interface AuthContext {
  sessionId: string;
  user: User;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Session de l'utilisateur connecté, null pour un visiteur. */
    auth: AuthContext | null;
  }
}

export interface AuthPluginDeps {
  env: Env;
  sessions: SessionService;
  clock: Clock;
}

/** Lit le cookie de session à chaque requête et attache l'utilisateur à `request.auth`. */
export async function registerAuth(
  app: FastifyInstance,
  { env, sessions }: AuthPluginDeps,
): Promise<void> {
  await app.register(cookie);
  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (request, reply) => {
    const token = request.cookies[env.SESSION_COOKIE_NAME];
    if (token === undefined || token === '') return;
    const resolved = await sessions.resolve(token);
    if (resolved === null) {
      clearSessionCookie(reply, env);
      return;
    }
    request.auth = resolved;
  });
}

export function setSessionCookie(reply: FastifyReply, env: Env, token: string): void {
  void reply.setCookie(env.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(reply: FastifyReply, env: Env): void {
  void reply.clearCookie(env.SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  });
}

export function isBanned(user: User, now: Date): boolean {
  return user.bannedUntil !== null && user.bannedUntil > now;
}

export function bannedError(user: User): AppError {
  const permanent = user.bannedUntil?.toISOString() === PERMANENT_BAN_UNTIL;
  const until = user.bannedUntil?.toLocaleDateString('fr-FR', { dateStyle: 'long' }) ?? '';
  const message = permanent
    ? 'Ton compte est suspendu définitivement.'
    : `Ton compte est suspendu jusqu’au ${until}.`;
  return new AppError(403, 'ACCOUNT_BANNED', message, {
    bannedUntil: user.bannedUntil?.toISOString() ?? null,
  });
}

/** Exige un utilisateur connecté et non banni. */
export function requireUser(request: FastifyRequest, clock: Clock): AuthContext {
  const auth = request.auth;
  if (auth === null) {
    throw new AppError(401, 'UNAUTHORIZED', 'Connecte-toi pour continuer.');
  }
  if (isBanned(auth.user, clock())) throw bannedError(auth.user);
  return auth;
}

/** Exige en plus une adresse email vérifiée (indispensable pour peindre). */
export function requireVerifiedUser(request: FastifyRequest, clock: Clock): AuthContext {
  const auth = requireUser(request, clock);
  if (auth.user.emailVerifiedAt === null) {
    throw new AppError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Confirme ton adresse email pour pouvoir peindre.',
    );
  }
  return auth;
}

const ROLE_RANK: Record<Role, number> = { USER: 0, MODERATOR: 1, ADMIN: 2 };

/** Exige un rôle au moins égal à `minimum` (un admin est aussi modérateur). */
export function requireRole(request: FastifyRequest, clock: Clock, minimum: Role): AuthContext {
  const auth = requireUser(request, clock);
  if (ROLE_RANK[auth.user.role] < ROLE_RANK[minimum]) {
    throw new AppError(403, 'FORBIDDEN', 'Tu n’as pas les droits pour faire ça.');
  }
  return auth;
}
