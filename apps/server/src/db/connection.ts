import type { PoolConfig } from 'mariadb';

/**
 * Convertit l'URL `mysql://…` (format attendu par la CLI Prisma) en configuration
 * de pool pour le pilote mariadb utilisé à l'exécution.
 */
export function poolConfigFromUrl(databaseUrl: string, connectionLimit: number): PoolConfig {
  const url = new URL(databaseUrl);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (database === '') {
    throw new Error('DATABASE_URL doit préciser le nom de la base.');
  }
  return {
    host: url.hostname,
    port: url.port === '' ? 3306 : Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    connectionLimit,
    // Délais courts : une base injoignable doit se voir vite, pas après 10 s d'attente.
    connectTimeout: 5_000,
    acquireTimeout: 5_000,
    // Toutes les dates sont stockées et comparées en UTC côté BDD.
    timezone: 'Z',
  };
}
