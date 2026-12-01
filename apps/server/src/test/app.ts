import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../app.js';
import type { Env } from '../config/env.js';
import type { Database } from '../db/prisma.js';
import { MemoryMailer } from '../mail/mailer.js';
import { type GraffRenderer, inProcessRenderer } from '../modules/publish/renderer.js';
import { LocalStorageDriver } from '../storage/storage.js';
import { testEnv } from './test-env.js';

/** Horloge contrôlée par le test. */
export class TestClock {
  private current: Date;

  constructor(start = '2026-06-01T10:00:00.000Z') {
    this.current = new Date(start);
  }

  readonly now = (): Date => new Date(this.current);

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export interface TestApp {
  app: FastifyInstance;
  mailer: MemoryMailer;
  clock: TestClock;
  env: Env;
  /** Requête JSON avec l'en-tête Origin du site, et le cookie de session éventuel. */
  request: (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    body?: unknown,
    cookie?: string,
  ) => Promise<LightMyRequestResponse>;
}

export async function createTestApp(
  db: Database,
  overrides: Partial<Env> = {},
  renderer?: GraffRenderer,
): Promise<TestApp> {
  const env = { ...testEnv(), ...overrides };
  const mailer = new MemoryMailer();
  const clock = new TestClock();
  // Chaque application de test écrit ses fichiers dans un dossier temporaire à part.
  const storage = new LocalStorageDriver(await mkdtemp(join(tmpdir(), 'og-test-storage-')));
  const app = await buildApp({
    env,
    db,
    mailer,
    clock: clock.now,
    storage,
    renderer: renderer ?? inProcessRenderer,
  });
  await app.ready();
  return {
    app,
    mailer,
    clock,
    env,
    request: (method, url, body, cookie) =>
      app.inject({
        method,
        url,
        headers: {
          origin: env.WEB_ORIGIN,
          ...(cookie !== undefined && { cookie }),
        },
        ...(body !== undefined && { payload: body as Record<string, unknown> }),
      }),
  };
}

/** Cookie de session posé par une réponse, au format de l'en-tête `Cookie`. */
export function sessionCookie(response: LightMyRequestResponse, name = 'og_session'): string {
  const cookie = response.cookies.find((c) => c.name === name);
  if (cookie === undefined || cookie.value === '') {
    throw new Error('Aucun cookie de session dans la réponse.');
  }
  return `${name}=${cookie.value}`;
}

/** Jeton contenu dans le dernier lien envoyé par email. */
export function tokenFromLink(link: string | null): string {
  const token = link === null ? null : new URL(link).searchParams.get('jeton');
  if (token === null) throw new Error('Aucun jeton dans le lien.');
  return token;
}

/** Ouvre une session pour un utilisateur existant et renvoie l'en-tête `Cookie`. */
export async function cookieFor(t: TestApp, userId: string): Promise<string> {
  const { token } = await t.app.services.sessions.create(userId, 'tests');
  return `${t.env.SESSION_COOKIE_NAME}=${token}`;
}
