import type { WallDisplayStatus } from './building.js';
import type {
  PresenceCountsEvent,
  PresenceFloorEvent,
  PresenceUpdate,
  PresenceWelcomeEvent,
} from './presence.js';

/**
 * Contrat des événements temps réel (Socket.IO), partagé client et serveur.
 * Rooms : `building:<id>`, `floor:<buildingId>:<index>`, `wall:<wallId>`, `edit:<editSessionId>`.
 */

export interface WallStatusEvent {
  wallId: number;
  wallCode: string;
  floorIndex: number;
  status: WallDisplayStatus;
  lockedBy: { pseudo: string } | null;
  /** Début de la réservation, horloge du serveur. */
  since: string | null;
}

/** Un graff vient d'être publié : tous les visiteurs du bâtiment le voient apparaître. */
export interface WallPublishedEvent {
  wallId: number;
  wallCode: string;
  floorIndex: number;
  versionId: string;
  author: { pseudo: string };
  title: string | null;
  thumbUrl: string;
}

/** Un graff masqué ou rétabli par la modération : l'étage doit relire ses textures. */
export interface WallModeratedEvent {
  wallId: number;
  wallCode: string;
  floorIndex: number;
  versionId: string;
  hidden: boolean;
}

export type LockRevokedReason = 'takeover' | 'expired' | 'admin' | 'released' | 'banned';

export interface LockRevokedEvent {
  wallCode: string;
  reason: LockRevokedReason;
}

export interface LockExpiringEvent {
  wallCode: string;
  secondsLeft: number;
}

export type Ack<T> = (
  response: { ok: true; data: T } | { ok: false; code: string; message: string },
) => void;

export interface ServerToClientEvents {
  'wall:status': (event: WallStatusEvent) => void;
  'wall:published': (event: WallPublishedEvent) => void;
  'wall:moderated': (event: WallModeratedEvent) => void;
  'lock:revoked': (event: LockRevokedEvent) => void;
  'lock:expiring': (event: LockExpiringEvent) => void;
  'presence:welcome': (event: PresenceWelcomeEvent) => void;
  'presence:floor': (event: PresenceFloorEvent) => void;
  'presence:counts': (event: PresenceCountsEvent) => void;
}

export interface ClientToServerEvents {
  'floor:join': (payload: { floorIndex: number }) => void;
  'floor:leave': (payload: { floorIndex: number }) => void;
  'lock:heartbeat': (
    payload: { wallCode: string; token: string; editSessionId: string },
    ack: Ack<{ leaseExpiresAt: string }>,
  ) => void;
  'presence:update': (payload: PresenceUpdate) => void;
  /** Le visiteur quitte la vue 3D (éditeur, autre page). */
  'presence:leave': () => void;
}

/** Limites par événement et par connexion (fenêtre glissante). */
export const SOCKET_RATE_LIMITS = {
  'floor:join': { max: 20, windowMs: 10_000 },
  'floor:leave': { max: 20, windowMs: 10_000 },
  'lock:heartbeat': { max: 1, windowMs: 10_000 },
  /** Quatre positions par seconde attendues : marge pour les à-coups du réseau. */
  'presence:update': { max: 12, windowMs: 2_000 },
} as const;
