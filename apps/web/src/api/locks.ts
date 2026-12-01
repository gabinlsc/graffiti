import {
  type GraffVersionDto,
  type LockGrant,
  heartbeatResponseSchema,
  lockGrantSchema,
  publishResponseSchema,
} from '@opengraffiti/shared';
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

/** Met le verrou en attente en quittant la page ; part même si l'onglet se ferme. */
export function pauseLock(wallCode: string, token: string): void {
  void fetch(`/api/v1/walls/${wallCode}/lock/pause`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
    keepalive: true,
  }).catch(() => undefined);
}

export async function publishWall(
  wallCode: string,
  body: { token: string; version: number; title: string; description: string; tags: string[] },
): Promise<GraffVersionDto> {
  return (await apiPost(`/walls/${wallCode}/publish`, body, publishResponseSchema)).version;
}
