import { describe, expect, it } from 'vitest';
import { poolConfigFromUrl } from './connection.js';

describe('poolConfigFromUrl', () => {
  it('extrait tous les paramètres de connexion', () => {
    expect(poolConfigFromUrl('mysql://og:p%40ss@db.local:3307/opengraffiti', 5)).toEqual({
      host: 'db.local',
      port: 3307,
      user: 'og',
      password: 'p@ss',
      database: 'opengraffiti',
      connectionLimit: 5,
      connectTimeout: 5_000,
      acquireTimeout: 5_000,
      timezone: 'Z',
    });
  });

  it('utilise le port MariaDB par défaut', () => {
    expect(poolConfigFromUrl('mariadb://og:x@localhost/base', 1).port).toBe(3306);
  });

  it('exige un nom de base', () => {
    expect(() => poolConfigFromUrl('mysql://og:x@localhost', 1)).toThrow(/nom de la base/);
  });
});
