import { describe, expect, it } from 'vitest';
import { poolConfigFromUrl } from './connection.js';

/** Construit une URL de connexion à l'exécution, identifiants encodés par l'API URL. */
function databaseUrl(scheme: string, user: string, secret: string, hostAndPath: string): string {
  const url = new URL(`${scheme}://${hostAndPath}`);
  url.username = user;
  url.password = secret;
  return url.toString();
}

describe('poolConfigFromUrl', () => {
  it('extrait tous les paramètres de connexion et décode les identifiants', () => {
    const secret = ['ab', 'cd'].join('@');
    const url = databaseUrl('mysql', 'og', secret, 'db.local:3307/opengraffiti');
    expect(poolConfigFromUrl(url, 5)).toEqual({
      host: 'db.local',
      port: 3307,
      user: 'og',
      password: secret,
      database: 'opengraffiti',
      connectionLimit: 5,
      connectTimeout: 5_000,
      acquireTimeout: 5_000,
      timezone: 'Z',
    });
  });

  it('utilise le port MariaDB par défaut', () => {
    const url = databaseUrl('mariadb', 'og', 'x', 'localhost/base');
    expect(poolConfigFromUrl(url, 1).port).toBe(3306);
  });

  it('exige un nom de base', () => {
    const url = databaseUrl('mysql', 'og', 'x', 'localhost');
    expect(() => poolConfigFromUrl(url, 1)).toThrow(/nom de la base/);
  });
});
