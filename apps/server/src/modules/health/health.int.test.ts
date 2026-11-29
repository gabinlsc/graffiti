import { healthResponseSchema } from '@opengraffiti/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { createDatabase } from '../../db/prisma.js';
import { createTestDatabase } from '../../test/db.js';
import { testEnv } from '../../test/test-env.js';

describe('GET /api/v1/health', () => {
  const db = createTestDatabase();

  afterAll(async () => {
    await db.$disconnect();
  });

  it('indique que tout fonctionne quand la base répond', async () => {
    const app = await buildApp({ env: testEnv(), db });
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    await app.close();

    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json())).toMatchObject({
      status: 'ok',
      database: 'ok',
    });
  });

  it('signale un état dégradé quand la base est injoignable', async () => {
    const env = { ...testEnv(), DATABASE_URL: 'mysql://nobody:x@127.0.0.1:1/absent' };
    const unreachable = createDatabase(env);
    const app = await buildApp({ env, db: unreachable });
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    await app.close();
    await unreachable.$disconnect();

    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json())).toMatchObject({
      status: 'degraded',
      database: 'unavailable',
    });
  });
});
