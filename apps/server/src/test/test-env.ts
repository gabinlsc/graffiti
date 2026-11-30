import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Env, loadEnv } from '../config/env.js';

const rootEnvFile = fileURLToPath(new URL('../../../../.env', import.meta.url));

/**
 * URL de la base de test. Volontairement distincte de DATABASE_URL :
 * les tests d'intégration vident les tables et ne doivent jamais viser la base de dev.
 */
export function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL === undefined && existsSync(rootEnvFile)) {
    process.loadEnvFile(rootEnvFile);
  }
  const url = process.env.TEST_DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error(
      'TEST_DATABASE_URL est requis pour les tests d’intégration (voir docker-compose.test.yml).',
    );
  }
  if (url === process.env.DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL doit viser une base différente de DATABASE_URL.');
  }
  return url;
}

export function testEnv(): Env {
  return loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    PORT: '0',
    WEB_ORIGIN: 'http://localhost:5173',
    DATABASE_URL: testDatabaseUrl(),
    DATABASE_POOL_SIZE: '5',
    RATE_LIMIT_ENABLED: 'false',
  });
}
