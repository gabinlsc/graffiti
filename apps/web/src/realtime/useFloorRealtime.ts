import type {
  FloorResponse,
  WallModeratedEvent,
  WallPublishedEvent,
  WallStatusEvent,
} from '@opengraffiti/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildingKeys } from '../api/building';
import { getSocket } from './socket';

/** Applique un changement de statut à l'étage en cache, sans recharger tout l'étage. */
export function applyWallStatus(
  floor: FloorResponse | undefined,
  event: WallStatusEvent,
): FloorResponse | undefined {
  if (floor?.walls.some((wall) => wall.code === event.wallCode) !== true) return floor;
  return {
    ...floor,
    walls: floor.walls.map((wall) =>
      wall.code === event.wallCode
        ? { ...wall, status: event.status, lockedBy: event.lockedBy, lockedSince: event.since }
        : wall,
    ),
  };
}

/**
 * Suit en direct les étages affichés : statuts des murs mis à jour à la volée.
 * À la reconnexion, les étages sont relus par l'API pour rattraper ce qui a été manqué.
 */
export function useFloorRealtime(floorIndexes: readonly number[]): void {
  const client = useQueryClient();
  const key = floorIndexes.join(',');
  const joined = useRef<number[]>([]);

  useEffect(() => {
    const socket = getSocket();
    const indexes = key === '' ? [] : key.split(',').map(Number);

    for (const index of joined.current.filter((i) => !indexes.includes(i))) {
      socket.emit('floor:leave', { floorIndex: index });
    }
    for (const index of indexes) socket.emit('floor:join', { floorIndex: index });
    joined.current = indexes;

    const onStatus = (event: WallStatusEvent) => {
      client.setQueryData<FloorResponse>(buildingKeys.floor(event.floorIndex), (floor) =>
        applyWallStatus(floor, event),
      );
      void client.invalidateQueries({ queryKey: buildingKeys.wall(event.wallCode) });
    };
    const onReconnect = () => {
      for (const index of indexes) {
        socket.emit('floor:join', { floorIndex: index });
        void client.invalidateQueries({ queryKey: buildingKeys.floor(index) });
      }
    };
    // Nouveau graff, ou graff masqué/rétabli : l'étage et l'enveloppe extérieure sont relus
    // pour afficher la bonne texture.
    const onTextureChange = (event: WallPublishedEvent | WallModeratedEvent) => {
      void client.invalidateQueries({ queryKey: buildingKeys.floor(event.floorIndex) });
      void client.invalidateQueries({ queryKey: buildingKeys.exterior });
      void client.invalidateQueries({ queryKey: buildingKeys.wall(event.wallCode) });
    };
    socket.on('wall:status', onStatus);
    socket.on('wall:published', onTextureChange);
    socket.on('wall:moderated', onTextureChange);
    socket.io.on('reconnect', onReconnect);
    return () => {
      socket.off('wall:status', onStatus);
      socket.off('wall:published', onTextureChange);
      socket.off('wall:moderated', onTextureChange);
      socket.io.off('reconnect', onReconnect);
    };
  }, [key, client]);

  useEffect(
    () => () => {
      const socket = getSocket();
      for (const index of joined.current) socket.emit('floor:leave', { floorIndex: index });
      joined.current = [];
    },
    [],
  );
}

/** Compteurs du bâtiment rafraîchis (au plus toutes les 5 s) quand un statut change. */
export function useBuildingCountersRealtime(): void {
  const client = useQueryClient();
  useEffect(() => {
    const socket = getSocket();
    let timer: number | undefined;
    const onStatus = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void client.invalidateQueries({ queryKey: buildingKeys.summary, exact: true });
      }, 5000);
    };
    socket.on('wall:status', onStatus);
    return () => {
      socket.off('wall:status', onStatus);
      window.clearTimeout(timer);
    };
  }, [client]);
}
