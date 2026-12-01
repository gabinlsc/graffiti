import type { FastifyBaseLogger } from 'fastify';
import type { LockService } from '../modules/locks/lock.service.js';

/**
 * Lance le ménage des verrous à intervalle régulier, et une première fois immédiatement :
 * au redémarrage du serveur, l'état est réconcilié avant que les clients se reconnectent.
 * Une exécution n'en chevauche jamais une autre dans ce processus ; entre processus,
 * `GET_LOCK` assure l'exclusivité.
 */
export function startLockReaper(
  locks: LockService,
  intervalMs: number,
  log: FastifyBaseLogger,
): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await locks.reap();
    } catch (error) {
      log.error({ err: error }, 'Échec du ménage des verrous');
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
