import { apiErrorSchema, healthResponseSchema } from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { AppError } from './plugins/errors.js';
import { testEnv } from './test-utils.js';

describe('application', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp(testEnv);
    app.get('/test/app-error', () => {
      throw new AppError(409, 'CONFLICT', 'Conflit de test.', { wallId: 1 });
    });
    app.get('/test/crash', () => {
      throw new Error('détail interne');
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('répond sur la route de santé', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json()).status).toBe('ok');
  });

  it('renvoie une 404 au format standard', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/inexistant' });
    expect(res.statusCode).toBe(404);
    expect(apiErrorSchema.parse(res.json()).error.code).toBe('NOT_FOUND');
  });

  it('transmet les erreurs métier avec leur code', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/app-error' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: { code: 'CONFLICT', message: 'Conflit de test.', details: { wallId: 1 } },
    });
  });

  it('masque le détail des erreurs internes', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/crash' });
    expect(res.statusCode).toBe(500);
    const parsed = apiErrorSchema.parse(res.json());
    expect(parsed.error.code).toBe('INTERNAL_ERROR');
    expect(parsed.error.message).not.toContain('détail interne');
  });
});
