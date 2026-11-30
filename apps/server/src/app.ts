import { API_PREFIX } from '@opengraffiti/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import pkg from '../package.json' with { type: 'json' };
import type { Env } from './config/env.js';
import { type Database, pingDatabase } from './db/prisma.js';
import { type Clock, systemClock } from './lib/clock.js';
import { type Mailer, createMailer } from './mail/mailer.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { SessionService } from './modules/auth/sessions.js';
import { buildingRoutes } from './modules/building/building.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { registerAuth } from './plugins/auth.js';
import { registerErrorHandling } from './plugins/errors.js';
import { registerOriginCheck } from './plugins/origin.js';
import { registerRateLimit } from './plugins/rate-limit.js';

/** Champs retirés des logs : on ne journalise jamais de secret ni d'identifiant de session. */
const REDACTED_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
];

export interface AppDeps {
  env: Env;
  db: Database;
  /** Par défaut : transport choisi par MAIL_TRANSPORT. Les tests injectent un MemoryMailer. */
  mailer?: Mailer;
  /** Par défaut : l'horloge système. Les tests injectent une horloge contrôlée. */
  clock?: Clock;
}

/**
 * Construit l'application Fastify sans la démarrer (utilisé aussi par les tests).
 * La connexion à la base est fournie de l'extérieur : l'appelant en garde la maîtrise.
 */
export async function buildApp({
  env,
  db,
  mailer,
  clock = systemClock,
}: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: { paths: REDACTED_PATHS, censor: '[masqué]' },
      ...(env.NODE_ENV === 'development' && {
        transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } },
      }),
    },
    trustProxy: env.NODE_ENV === 'production',
  });

  registerErrorHandling(app);
  registerOriginCheck(app, env.WEB_ORIGIN);
  await registerRateLimit(app, env.RATE_LIMIT_ENABLED);

  const sessions = new SessionService(db, clock);
  await registerAuth(app, { env, sessions, clock });
  const auth = new AuthService({
    db,
    sessions,
    mailer: mailer ?? createMailer(env, app.log),
    clock,
    env,
    log: app.log,
  });

  await app.register(
    (api, _options, done) => {
      healthRoutes(api, { version: pkg.version, pingDatabase: () => pingDatabase(db) });
      buildingRoutes(api, { db, mediaBaseUrl: env.MEDIA_BASE_URL });
      authRoutes(api, { auth, sessions, env, clock });
      done();
    },
    { prefix: API_PREFIX },
  );

  return app;
}
