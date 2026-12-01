import type { FloorWall } from '@opengraffiti/shared';

/** Couleur et libellé de chaque statut de mur, partagés par les plans et les listes. */
export const STATUS_COLOR: Record<FloorWall['status'], string> = {
  free: '#e6e6e3',
  in_progress: '#ff2bd6',
  published: '#22e3f0',
};
export const STATUS_LABEL: Record<FloorWall['status'], string> = {
  free: 'libre',
  in_progress: 'en cours',
  published: 'publié',
};
