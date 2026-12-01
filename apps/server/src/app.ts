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
import { lockRoutes } from './modules/locks/lock.routes.js';
import { LockService, lockConfigFromEnv } from './modules/locks/lock.service.js';
import { startDraftPurge } from './jobs/draftPurge.js';
import { startLockReaper } from './jobs/lockReaper.js';
import { draftRoutes } from './modules/drafts/draft.routes.js';
import { publishRoutes } from './modules/publish/publish.routes.js';
import { moderationRoutes } from './modules/moderation/moderation.routes.js';
import { ModerationService } from './modules/moderation/moderation.service.js';
import { registerOpenGraph } from './modules/social/openGraph.js';
import { socialRoutes } from './modules/social/social.routes.js';
import { SocialService } from './modules/social/social.service.js';
import { PublishService } from './modules/publish/publish.service.js';
import { type GraffRenderer, WorkerRenderer } from './modules/publish/renderer.js';
import { DraftService } from './modules/drafts/draft.service.js';
import { registerDevMedia } from './storage/devMedia.js';
import { LocalStorageDriver, type StorageDriver } from './storage/storage.js';
import { RealtimeGateway } from './realtime/gateway.js';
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
  /** Tâches planifiées (ménage des verrous). Désactivées par défaut : les tests les pilotent. */
  startJobs?: boolean;
  /** Par défaut : disque local dans STORAGE_DIR. Les tests fournissent un dossier temporaire. */
  storage?: StorageDriver;
  /** Par défaut : rendu dans un fil dédié. Les tests rendent dans le processus. */
  renderer?: GraffRenderer;
}

/** Services exposés sur l'instance, pour les tâches planifiées et les tests. */
export interface AppServices {
  locks: LockService;
  drafts: DraftService;
  realtime: RealtimeGateway;
  sessions: SessionService;
}

declare module 'fastify' {
  interface FastifyInstance {
    services: AppServices;
  }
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
  startJobs = false,
  storage = new LocalStorageDriver(env.STORAGE_DIR),
  renderer = new WorkerRenderer(),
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

  const realtime = new RealtimeGateway(app, { env, db, sessions, clock });
  const locks = new LockService(db, clock, lockConfigFromEnv(env), realtime, app.log);
  realtime.attachLocks(locks);
  const drafts = new DraftService(db, storage, locks, clock, app.log);
  const publisher = new PublishService(
    db,
    storage,
    locks,
    renderer,
    realtime,
    clock,
    env.MEDIA_BASE_URL,
    app.log,
  );
  const social = new SocialService(db, storage, clock, env.MEDIA_BASE_URL);
  const moderation = new ModerationService(db, locks, realtime, clock, env.MEDIA_BASE_URL, app.log);
  app.decorate('services', { locks, drafts, realtime, sessions });
  if (env.WEB_INDEX_PATH !== undefined) {
    registerOpenGraph(app, {
      db,
      indexPath: env.WEB_INDEX_PATH,
      publicOrigin: new URL(env.WEB_ORIGIN).origin,
      mediaBaseUrl: env.MEDIA_BASE_URL,
    });
  }

  // En production, Nginx sert /media/ directement depuis le stockage. En développement et en
  // test, le serveur s'en charge (derrière le proxy de Vite).
  if (env.NODE_ENV !== 'production') registerDevMedia(app, storage);

  if (startJobs) {
    const stopReaper = startLockReaper(locks, env.LOCK_REAPER_INTERVAL_SECONDS * 1000, app.log);
    const stopPurge = startDraftPurge(drafts, 3_600_000, app.log);
    app.addHook('onClose', (_instance, done) => {
      stopReaper();
      stopPurge();
      done();
    });
  }

  await app.register(
    (api, _options, done) => {
      healthRoutes(api, { version: pkg.version, pingDatabase: () => pingDatabase(db) });
      buildingRoutes(api, { db, mediaBaseUrl: env.MEDIA_BASE_URL });
      authRoutes(api, { auth, sessions, env, clock });
      lockRoutes(api, { locks, clock });
      draftRoutes(api, { drafts, clock });
      publishRoutes(api, { publisher, clock });
      socialRoutes(api, { social, clock });
      moderationRoutes(api, { moderation, clock });
      done();
    },
    { prefix: API_PREFIX },
  );

  return app;
}
