import {
  PRESENCE,
  type PresenceCountsEvent,
  type PresencePerson,
  type PresenceUpdate,
} from '@opengraffiti/shared';
import { useEffect } from 'react';
import { create } from 'zustand';
import { livePose } from '../world/livePose';
import type { AppSocket } from './socket';
import { getSocket } from './socket';

interface PresenceState {
  /** Notre propre identifiant de présence : on ne se dessine pas soi-même. */
  selfId: string | null;
  /** Autres visiteurs, par étage suivi. */
  floors: Record<number, PresencePerson[]>;
  counts: PresenceCountsEvent;
}

export const usePresence = create<PresenceState>(() => ({
  selfId: null,
  floors: {},
  counts: { total: 0, floors: {} },
}));

/** Branché une seule fois, à la création de la connexion : aucun message d'accueil n'est manqué. */
export function bindPresence(socket: AppSocket): void {
  socket.on('presence:welcome', ({ id }) => {
    usePresence.setState({ selfId: id });
  });
  socket.on('presence:floor', ({ floorIndex, people }) => {
    const { selfId, floors } = usePresence.getState();
    usePresence.setState({
      floors: { ...floors, [floorIndex]: people.filter((person) => person.id !== selfId) },
    });
  });
  socket.on('presence:counts', (counts) => {
    usePresence.setState({ counts });
  });
}

/** Seuils sous lesquels un déplacement n'est pas renvoyé. */
const MIN_MOVE = 0.05;
const MIN_TURN = 0.05;
/** Renvoi périodique même immobile, bien avant l'oubli côté serveur. */
const KEEPALIVE_MS = PRESENCE.staleMs / 3;

export function hasMoved(previous: PresenceUpdate | null, next: PresenceUpdate): boolean {
  if (previous === null) return true;
  return (
    previous.floorIndex !== next.floorIndex ||
    previous.visible !== next.visible ||
    Math.hypot(next.x - previous.x, next.y - previous.y, next.z - previous.z) > MIN_MOVE ||
    Math.abs(next.yaw - previous.yaw) > MIN_TURN
  );
}

/**
 * Envoie la position du joueur tant que la vue intérieure est affichée, au plus quatre fois
 * par seconde et seulement quand elle change. En quittant la vue, le visiteur disparaît.
 */
export function usePresenceReporter(visible: boolean): void {
  useEffect(() => {
    const socket = getSocket();
    let last: PresenceUpdate | null = null;
    let lastSent = 0;
    const timer = window.setInterval(() => {
      if (!livePose.active || !socket.connected) return;
      const next: PresenceUpdate = {
        floorIndex: livePose.floor,
        x: livePose.x,
        y: livePose.y,
        z: livePose.z,
        yaw: livePose.yaw,
        visible,
      };
      const now = Date.now();
      if (!hasMoved(last, next) && now - lastSent < KEEPALIVE_MS) return;
      socket.emit('presence:update', next);
      last = next;
      lastSent = now;
    }, PRESENCE.sendIntervalMs);
    // Après une reconnexion, le serveur nous a oubliés : position renvoyée au prochain tour.
    const onConnect = () => {
      last = null;
    };
    socket.on('connect', onConnect);
    return () => {
      window.clearInterval(timer);
      socket.off('connect', onConnect);
      socket.emit('presence:leave');
    };
  }, [visible]);
}
