import { type LockGrant, heartbeatResponseSchema, lockGrantSchema } from '@opengraffiti/shared';
import { apiPost, apiSend } from './client';

export function acquireLock(wallCode: string, editSessionId: string): Promise<LockGrant> {
  return apiPost(`/walls/${wallCode}/lock`, { editSessionId }, lockGrantSchema);
}

export function takeoverLock(wallCode: string, editSessionId: string): Promise<LockGrant> {
  return apiPost(`/walls/${wallCode}/lock/takeover`, { editSessionId }, lockGrantSchema);
}

export function heartbeatLockRest(wallCode: string, token: string) {
  return apiPost(`/walls/${wallCode}/lock/heartbeat`, { token }, heartbeatResponseSchema);
}

export function releaseLock(wallCode: string, token: string): Promise<void> {
  return apiSend('DELETE', `/walls/${wallCode}/lock`, { token });
}
