import type { LockExpiringEvent, LockRevokedEvent, WallStatusEvent } from '@opengraffiti/shared';
import pino from 'pino';
import type { Database } from '../db/prisma.js';
import type { LockNotifier } from '../modules/locks/lock.notifier.js';
import { type LockConfig, LockService } from '../modules/locks/lock.service.js';
import { TestClock } from './app.js';

/** Notificateur de test : garde chaque événement pour les assertions. */
export class RecordingNotifier implements LockNotifier {
  readonly statuses: WallStatusEvent[] = [];
  readonly revoked: { editSessionId: string; event: LockRevokedEvent }[] = [];
  readonly expiring: { editSessionId: string; event: LockExpiringEvent }[] = [];

  wallStatus(_buildingId: number, event: WallStatusEvent): void {
    this.statuses.push(event);
  }

  lockRevoked(editSessionId: string, event: LockRevokedEvent): void {
    this.revoked.push({ editSessionId, event });
  }

  lockExpiring(editSessionId: string, event: LockExpiringEvent): void {
    this.expiring.push({ editSessionId, event });
  }
}

export const TEST_LOCK_CONFIG: LockConfig = {
  leaseMs: 90_000,
  holdMs: 30 * 60_000,
  draftTtlMs: 24 * 3_600_000,
  maxPerUser: 1,
  overpaintAfterMs: null,
  expiringWarningMs: 30_000,
};

export function createLockService(db: Database, overrides: Partial<LockConfig> = {}) {
  const clock = new TestClock();
  const notifier = new RecordingNotifier();
  const service = new LockService(
    db,
    clock.now,
    { ...TEST_LOCK_CONFIG, ...overrides },
    notifier,
    pino({ level: 'silent' }),
  );
  return { service, clock, notifier };
}
