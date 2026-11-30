import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const base = {
  WEB_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'mysql://user:pass@127.0.0.1:3306/db',
};

describe('loadEnv', () => {
  it('applique les valeurs par défaut', () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.DATABASE_POOL_SIZE).toBe(10);
  });

  it('refuse une configuration incomplète en listant chaque variable', () => {
    expect(() => loadEnv({})).toThrow(/WEB_ORIGIN[\s\S]*DATABASE_URL/);
  });

  it('refuse un port invalide', () => {
    expect(() => loadEnv({ ...base, PORT: '99999' })).toThrow(/PORT/);
  });

  it('refuse une URL de base qui n’est pas MariaDB', () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: 'postgres://u:p@h/db' })).toThrow(/DATABASE_URL/);
  });
});
