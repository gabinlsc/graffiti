import type { HealthResponse } from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';

export interface HealthDeps {
  version: string;
  pingDatabase: () => Promise<boolean>;
}

export function healthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  app.get('/health', async (): Promise<HealthResponse> => {
    const databaseUp = await deps.pingDatabase();
    return {
      status: databaseUp ? 'ok' : 'degraded',
      version: deps.version,
      uptimeSeconds: Math.round(process.uptime()),
      database: databaseUp ? 'ok' : 'unavailable',
    };
  });
}
