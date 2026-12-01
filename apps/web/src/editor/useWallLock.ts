import {
  type Ack,
  LOCK_DEFAULTS,
  type LockGrant,
  type LockRevokedReason,
} from '@opengraffiti/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from '../api/client';
import { acquireLock, heartbeatLockRest, pauseLock, releaseLock, takeoverLock } from '../api/locks';
import { getSocket } from '../realtime/socket';
import { editSessionId } from './editSession';

type HeartbeatAck = Parameters<Ack<{ leaseExpiresAt: string }>>[0];

export type LockPhase =
  | { kind: 'acquiring' }
  | { kind: 'held'; grant: LockGrant; secondsLeft: number | null }
  | { kind: 'elsewhere' }
  | { kind: 'refused'; code: string; message: string }
  | { kind: 'revoked'; reason: LockRevokedReason }
  | { kind: 'released' };

function refusal(error: unknown): LockPhase {
  if (error instanceof ApiRequestError) {
    if (error.code === 'LOCK_HELD_ELSEWHERE') return { kind: 'elsewhere' };
    return { kind: 'refused', code: error.code, message: error.message };
  }
  return {
    kind: 'refused',
    code: 'INTERNAL_ERROR',
    message: 'Une erreur inattendue est survenue.',
  };
}

/**
 * Cycle de vie du verrou d'un mur depuis l'éditeur : réservation à l'ouverture, heartbeat
 * toutes les 30 s (par la connexion temps réel, par l'API en secours), révocation, reprise
 * depuis un autre onglet et abandon.
 */
export function useWallLock(wallCode: string) {
  const [phase, setPhase] = useState<LockPhase>({ kind: 'acquiring' });
  const [session] = useState(editSessionId);
  const started = useRef(false);
  const grantRef = useRef<LockGrant | null>(null);

  const hold = useCallback((grant: LockGrant) => {
    grantRef.current = grant;
    setPhase({ kind: 'held', grant, secondsLeft: null });
  }, []);

  const lose = useCallback((next: LockPhase) => {
    grantRef.current = null;
    setPhase(next);
  }, []);

  // Une seule demande à l'ouverture, même en double rendu de développement.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    acquireLock(wallCode, session).then(hold, (error: unknown) => {
      lose(refusal(error));
    });
  }, [wallCode, session, hold, lose]);

  const heartbeat = useCallback(async () => {
    const grant = grantRef.current;
    if (grant === null) return;
    const socket = getSocket();
    try {
      if (socket.connected) {
        const ack = (await socket.timeout(5000).emitWithAck('lock:heartbeat', {
          wallCode,
          token: grant.token,
          editSessionId: session,
        })) as HeartbeatAck;
        if (ack.ok) {
          setPhase((p) => (p.kind === 'held' ? { ...p, secondsLeft: null } : p));
          return;
        }
        if (ack.code === 'LOCK_INVALID') {
          lose({ kind: 'revoked', reason: 'expired' });
          return;
        }
        if (ack.code !== 'RATE_LIMITED') return;
      }
      await heartbeatLockRest(wallCode, grant.token);
      setPhase((p) => (p.kind === 'held' ? { ...p, secondsLeft: null } : p));
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'LOCK_INVALID') {
        lose({ kind: 'revoked', reason: 'expired' });
      }
      // Erreur réseau : le prochain heartbeat réessaiera ; le serveur garde le mur 30 min.
    }
  }, [wallCode, session, lose]);

  const held = phase.kind === 'held';
  useEffect(() => {
    if (!held) return;
    const socket = getSocket();
    const timer = window.setInterval(() => void heartbeat(), LOCK_DEFAULTS.heartbeatSeconds * 1000);
    const onRevoked = (event: { wallCode: string; reason: LockRevokedReason }) => {
      if (event.wallCode === wallCode) lose({ kind: 'revoked', reason: event.reason });
    };
    const onExpiring = (event: { wallCode: string; secondsLeft: number }) => {
      if (event.wallCode !== wallCode) return;
      setPhase((p) => (p.kind === 'held' ? { ...p, secondsLeft: event.secondsLeft } : p));
      void heartbeat();
    };
    // À chaque (re)connexion temps réel, un heartbeat par la socket fait rejoindre à l'onglet
    // la room où il recevra une éventuelle révocation.
    const onConnect = () => void heartbeat();
    socket.on('lock:revoked', onRevoked);
    socket.on('lock:expiring', onExpiring);
    socket.on('connect', onConnect);
    // Premier heartbeat dès l'ouverture : l'onglet rejoint tout de suite la room de révocation.
    const first = window.setTimeout(() => void heartbeat(), 0);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      socket.off('lock:revoked', onRevoked);
      socket.off('lock:expiring', onExpiring);
      socket.off('connect', onConnect);
    };
  }, [held, wallCode, heartbeat, lose]);

  // En quittant la page (fermeture, navigation), le mur passe tout de suite en attente :
  // il reste à nous 30 minutes et se reprend sans conflit depuis un nouvel onglet.
  useEffect(() => {
    if (!held) return;
    const pause = () => {
      const grant = grantRef.current;
      if (grant !== null) pauseLock(wallCode, grant.token);
    };
    window.addEventListener('pagehide', pause);
    return () => {
      window.removeEventListener('pagehide', pause);
      pause();
    };
  }, [held, wallCode]);

  const takeover = useCallback(() => {
    setPhase({ kind: 'acquiring' });
    takeoverLock(wallCode, session).then(hold, (error: unknown) => {
      lose(refusal(error));
    });
  }, [wallCode, session, hold, lose]);

  const release = useCallback(async () => {
    const grant = grantRef.current;
    if (grant === null) return;
    await releaseLock(wallCode, grant.token);
    lose({ kind: 'released' });
  }, [wallCode, lose]);

  /** Révocation constatée ailleurs (sauvegarde refusée) : l'onglet passe en lecture seule. */
  const revoke = useCallback(
    (reason: LockRevokedReason) => {
      lose({ kind: 'revoked', reason });
    },
    [lose],
  );

  return { phase, takeover, release, revoke };
}
