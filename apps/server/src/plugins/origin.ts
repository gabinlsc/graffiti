import type { FastifyInstance } from 'fastify';
import { AppError } from './errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isAllowed(
  origin: string | undefined,
  referer: string | undefined,
  allowed: string,
): boolean {
  if (origin !== undefined) return origin === allowed;
  return referer !== undefined && URL.canParse(referer) && new URL(referer).origin === allowed;
}

/**
 * Protection CSRF : toute requête qui modifie quelque chose doit venir du site lui-même.
 * On exige un en-tête `Origin` (ou à défaut `Referer`) égal à WEB_ORIGIN. Combiné au cookie
 * `SameSite=Lax`, cela bloque les formulaires et scripts d'autres sites.
 */
export function registerOriginCheck(app: FastifyInstance, webOrigin: string): void {
  const allowed = new URL(webOrigin).origin;
  app.addHook('onRequest', (request, _reply, done) => {
    if (
      SAFE_METHODS.has(request.method) ||
      isAllowed(request.headers.origin, request.headers.referer, allowed)
    ) {
      done();
      return;
    }
    done(new AppError(403, 'ORIGIN_REJECTED', 'Requête refusée : elle ne provient pas du site.'));
  });
}
