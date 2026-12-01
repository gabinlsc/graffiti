import type { FastifyInstance } from 'fastify';
import { AppError } from '../plugins/errors.js';
import type { StorageDriver } from './storage.js';

/** Seuls les fichiers publics (images des graffs) sont exposés, jamais les brouillons. */
const PUBLIC_MEDIA = /^graffs\/[a-z0-9/_.-]+\.webp$/i;

/** Équivalent de développement du bloc `location /media/` de Nginx. */
export function registerDevMedia(app: FastifyInstance, storage: StorageDriver): void {
  app.get('/media/*', async (request, reply) => {
    const key = (request.params as { '*': string })['*'];
    if (!PUBLIC_MEDIA.test(key)) throw new AppError(404, 'NOT_FOUND', 'Fichier introuvable.');
    const bytes = await storage.get(key).catch(() => null);
    if (bytes === null) throw new AppError(404, 'NOT_FOUND', 'Fichier introuvable.');
    return reply
      .header('content-type', 'image/webp')
      .header('cache-control', 'public, max-age=3600')
      .send(Buffer.from(bytes));
  });
}
