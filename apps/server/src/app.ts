import { API_PREFIX } from '@opengraffiti/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import pkg from '../package.json' with { type: 'json' };
import type { Env } from './config/env.js';
import { type Database, pingDatabase } from './db/prisma.js';
import { buildingRoutes } from './modules/building/building.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { registerErrorHandling } from './plugins/errors.js';

/** Champs retirés des logs : on ne journalise jamais de secret ni d'identifiant de session. */
const REDACTED_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
];

export interface AppDeps {
  env: Env;
  db: Database;
}

/**
 * Construit l'application Fastify sans la démarrer (utilisé aussi par les tests).
 * La connexion à la base est fournie de l'extérieur : l'appelant en garde la maîtrise.
 */
export async function buildApp({ env, db }: AppDeps): Promise<FastifyInstance> {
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

  await app.register(
    (api) => {
      healthRoutes(api, { version: pkg.version, pingDatabase: () => pingDatabase(db) });
      buildingRoutes(api, { db, mediaBaseUrl: env.MEDIA_BASE_URL });
    },
    { prefix: API_PREFIX },
  );

  return app;
}
