import {
  type AuthResponse,
  type MeResponse,
  forgotPasswordBodySchema,
  loginBodySchema,
  registerBodySchema,
  resetPasswordBodySchema,
  verifyEmailBodySchema,
} from '@opengraffiti/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Env } from '../../config/env.js';
import type { Clock } from '../../lib/clock.js';
import { clearSessionCookie, requireUser, setSessionCookie } from '../../plugins/auth.js';
import { RATE_LIMITS } from '../../plugins/rate-limit.js';
import { parseInput } from '../../plugins/validation.js';
import type { User } from '../../generated/prisma/client.js';
import { type AuthService, toMeUser } from './auth.service.js';
import type { SessionService } from './sessions.js';

export interface AuthRoutesDeps {
  auth: AuthService;
  sessions: SessionService;
  env: Env;
  clock: Clock;
}

export function authRoutes(
  app: FastifyInstance,
  { auth, sessions, env, clock }: AuthRoutesDeps,
): void {
  const authLimit = { rateLimit: RATE_LIMITS.auth };

  /**
   * Ouvre une session neuve. L'éventuelle session précédente est détruite :
   * l'identifiant change à chaque connexion (protection contre la fixation de session).
   */
  async function openSession(
    request: FastifyRequest,
    reply: FastifyReply,
    user: User,
  ): Promise<AuthResponse> {
    if (request.auth !== null) await sessions.destroy(request.auth.sessionId);
    const { token } = await sessions.create(user.id, request.headers['user-agent']);
    setSessionCookie(reply, env, token);
    return { user: toMeUser(user) };
  }

  app.post('/auth/register', { config: authLimit }, async (request, reply) => {
    const body = parseInput(registerBodySchema, request.body);
    const user = await auth.register(body);
    const response = await openSession(request, reply, user);
    return reply.status(201).send(response);
  });

  app.post('/auth/login', { config: authLimit }, async (request, reply) => {
    const { login, password } = parseInput(loginBodySchema, request.body);
    const user = await auth.login(login, password);
    return openSession(request, reply, user);
  });

  app.post('/auth/logout', async (request, reply) => {
    if (request.auth !== null) await sessions.destroy(request.auth.sessionId);
    clearSessionCookie(reply, env);
    return reply.status(204).send();
  });

  app.post('/auth/logout-all', async (request, reply) => {
    const { user } = requireUser(request, clock);
    await sessions.destroyAllForUser(user.id);
    clearSessionCookie(reply, env);
    return reply.status(204).send();
  });

  app.post('/auth/verify-email', { config: authLimit }, async (request, reply) => {
    const { token } = parseInput(verifyEmailBodySchema, request.body);
    await auth.verifyEmail(token);
    return reply.status(204).send();
  });

  app.post(
    '/auth/resend-verification',
    { config: { rateLimit: RATE_LIMITS.emailResend } },
    async (request, reply) => {
      const { user } = requireUser(request, clock);
      await auth.resendVerification(user);
      return reply.status(204).send();
    },
  );

  app.post('/auth/forgot-password', { config: authLimit }, async (request, reply) => {
    const { email } = parseInput(forgotPasswordBodySchema, request.body);
    await auth.forgotPassword(email);
    return reply.status(204).send();
  });

  app.post('/auth/reset-password', { config: authLimit }, async (request, reply) => {
    const { token, password } = parseInput(resetPasswordBodySchema, request.body);
    await auth.resetPassword(token, password);
    clearSessionCookie(reply, env);
    return reply.status(204).send();
  });

  app.get('/me', (request): MeResponse => ({
    user: request.auth === null ? null : toMeUser(request.auth.user),
  }));
}
