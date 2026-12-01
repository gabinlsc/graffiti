import type { ClientToServerEvents, ServerToClientEvents } from '@opengraffiti/shared';
import { type Socket, io } from 'socket.io-client';
import { bindPresence } from './presence';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | null = null;

/**
 * Connexion temps réel unique pour tout l'onglet, ouverte à la première utilisation.
 * Même origine que le site : le cookie de session est envoyé automatiquement.
 */
export function getSocket(): AppSocket {
  if (socket === null) {
    socket = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });
    bindPresence(socket);
  }
  return socket;
}

/** Après connexion ou déconnexion : la passerelle relit le cookie à la reconnexion. */
export function reconnectSocket(): void {
  if (socket === null) return;
  socket.disconnect();
  socket.connect();
}
