import type { HealthResponse } from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';

export function healthRoutes(app: FastifyInstance, version: string): void {
  app.get('/health', (): HealthResponse => ({
    status: 'ok',
    version,
    uptimeSeconds: Math.round(process.uptime()),
  }));
}
