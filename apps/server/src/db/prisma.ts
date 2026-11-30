import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import type { Env } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { poolConfigFromUrl } from './connection.js';

export type Database = PrismaClient;

export function createDatabase(env: Pick<Env, 'DATABASE_URL' | 'DATABASE_POOL_SIZE'>): Database {
  const adapter = new PrismaMariaDb(poolConfigFromUrl(env.DATABASE_URL, env.DATABASE_POOL_SIZE));
  return new PrismaClient({ adapter });
}

/**
 * Vérifie que la base répond, sans lever d'exception.
 * Borné dans le temps : une base injoignable ne doit pas bloquer la route de santé.
 */
export async function pingDatabase(db: Database, timeoutMs = 2_000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
  });
  const probe = db.$queryRaw`SELECT 1`.then(
    () => true,
    () => false,
  );
  try {
    return await Promise.race([probe, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
