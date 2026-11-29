import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('applique les valeurs par défaut', () => {
    const env = loadEnv({ WEB_ORIGIN: 'http://localhost:5173' });
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
  });

  it('refuse une configuration incomplète', () => {
    expect(() => loadEnv({})).toThrow(/WEB_ORIGIN/);
  });

  it('refuse un port invalide', () => {
    expect(() => loadEnv({ WEB_ORIGIN: 'http://localhost:5173', PORT: '99999' })).toThrow(/PORT/);
  });
});
