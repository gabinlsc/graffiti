import { apiErrorSchema } from '@opengraffiti/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError, registerErrorHandling } from './errors.js';

describe('gestion des erreurs', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerErrorHandling(app);
    app.get('/app-error', () => {
      throw new AppError(409, 'CONFLICT', 'Conflit de test.', { wallId: 1 });
    });
    app.get('/crash', () => {
      throw new Error('détail interne');
    });
    app.post(
      '/validated',
      {
        schema: {
          body: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
          },
        },
      },
      () => ({ ok: true }),
    );
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('renvoie une 404 au format standard', async () => {
    const res = await app.inject({ method: 'GET', url: '/inexistant' });
    expect(res.statusCode).toBe(404);
    expect(apiErrorSchema.parse(res.json()).error.code).toBe('NOT_FOUND');
  });

  it('transmet les erreurs métier avec leur code', async () => {
    const res = await app.inject({ method: 'GET', url: '/app-error' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: { code: 'CONFLICT', message: 'Conflit de test.', details: { wallId: 1 } },
    });
  });

  it('masque le détail des erreurs internes', async () => {
    const res = await app.inject({ method: 'GET', url: '/crash' });
    expect(res.statusCode).toBe(500);
    const parsed = apiErrorSchema.parse(res.json());
    expect(parsed.error.code).toBe('INTERNAL_ERROR');
    expect(parsed.error.message).not.toContain('détail interne');
  });

  it('signale les requêtes invalides', async () => {
    const res = await app.inject({ method: 'POST', url: '/validated', payload: {} });
    expect(res.statusCode).toBe(400);
    expect(apiErrorSchema.parse(res.json()).error.code).toBe('VALIDATION_FAILED');
  });
});
