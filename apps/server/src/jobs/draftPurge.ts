import type { FastifyBaseLogger } from 'fastify';
import type { DraftService } from '../modules/drafts/draft.service.js';

/** Purge horaire des brouillons abandonnés expirés (et une fois au démarrage). */
export function startDraftPurge(
  drafts: DraftService,
  intervalMs: number,
  log: FastifyBaseLogger,
): () => void {
  const run = () => {
    drafts.purgeExpired().catch((error: unknown) => {
      log.error({ err: error }, 'Échec de la purge des brouillons');
    });
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
