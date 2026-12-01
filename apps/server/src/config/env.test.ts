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

  it('exige SMTP_URL quand le transport est smtp', () => {
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: 'smtp' })).toThrow(/SMTP_URL/);
    expect(
      loadEnv({ ...base, MAIL_TRANSPORT: 'smtp', SMTP_URL: 'smtp://mail.local:587' }).SMTP_URL,
    ).toBe('smtp://mail.local:587');
  });

  it('désactive la reprise des murs publiés par défaut', () => {
    expect(loadEnv(base).ALLOW_OVERPAINT_AFTER_DAYS).toBeNull();
    expect(
      loadEnv({ ...base, ALLOW_OVERPAINT_AFTER_DAYS: '' }).ALLOW_OVERPAINT_AFTER_DAYS,
    ).toBeNull();
    expect(loadEnv({ ...base, ALLOW_OVERPAINT_AFTER_DAYS: '90' }).ALLOW_OVERPAINT_AFTER_DAYS).toBe(
      90,
    );
    expect(() => loadEnv({ ...base, ALLOW_OVERPAINT_AFTER_DAYS: 'jamais' })).toThrow(
      /ALLOW_OVERPAINT/,
    );
  });

  it('lit les booléens textuels', () => {
    expect(loadEnv({ ...base, RATE_LIMIT_ENABLED: 'false' }).RATE_LIMIT_ENABLED).toBe(false);
    expect(loadEnv(base).RATE_LIMIT_ENABLED).toBe(true);
  });

  it('refuse une URL de base qui n’est pas MariaDB', () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: 'postgres://u:p@h/db' })).toThrow(/DATABASE_URL/);
  });
});
