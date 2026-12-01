import type { LockExpiringEvent, LockRevokedEvent, WallStatusEvent } from '@opengraffiti/shared';

/**
 * Diffusion des changements de verrou. Le service ne connaît pas Socket.IO :
 * la passerelle temps réel fournit l'implémentation, les tests un enregistreur.
 */
export interface LockNotifier {
  wallStatus(buildingId: number, event: WallStatusEvent): void;
  /** Prévient l'onglet qui détenait le verrou qu'il ne l'a plus. */
  lockRevoked(editSessionId: string, event: LockRevokedEvent): void;
  lockExpiring(editSessionId: string, event: LockExpiringEvent): void;
}

export const silentNotifier: LockNotifier = {
  wallStatus: () => undefined,
  lockRevoked: () => undefined,
  lockExpiring: () => undefined,
};
