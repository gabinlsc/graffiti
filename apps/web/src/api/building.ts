import {
  BUILDING_CONFIG,
  buildingResponseSchema,
  exteriorResponseSchema,
  floorResponseSchema,
  versionsResponseSchema,
  wallDetailResponseSchema,
} from '@opengraffiti/shared';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from './client';

/** Bâtiment affiché : un seul au lancement. */
export const BUILDING_SLUG = BUILDING_CONFIG.slug;

export const buildingKeys = {
  summary: ['building', BUILDING_SLUG] as const,
  exterior: ['building', BUILDING_SLUG, 'exterior'] as const,
  floor: (index: number) => ['building', BUILDING_SLUG, 'floor', index] as const,
  wall: (code: string) => ['wall', code] as const,
  versions: (code: string) => ['wall', code, 'versions'] as const,
};

export function useBuilding() {
  return useQuery({
    queryKey: buildingKeys.summary,
    queryFn: () => apiGet(`/buildings/${BUILDING_SLUG}`, buildingResponseSchema),
    refetchInterval: 60_000,
  });
}

export function useExterior() {
  return useQuery({
    queryKey: buildingKeys.exterior,
    queryFn: () => apiGet(`/buildings/${BUILDING_SLUG}/exterior`, exteriorResponseSchema),
    staleTime: 60_000,
  });
}

export function floorQuery(index: number) {
  return {
    queryKey: buildingKeys.floor(index),
    queryFn: () =>
      apiGet(`/buildings/${BUILDING_SLUG}/floors/${String(index)}`, floorResponseSchema),
    staleTime: 30_000,
  };
}

export function useWallDetail(code: string | null) {
  return useQuery({
    queryKey: buildingKeys.wall(code ?? ''),
    queryFn: () => apiGet(`/walls/${code ?? ''}`, wallDetailResponseSchema),
    enabled: code !== null,
  });
}

/** Strates d'un mur : toutes ses versions publiées. */
export function useWallVersions(code: string, enabled: boolean) {
  return useQuery({
    queryKey: buildingKeys.versions(code),
    queryFn: () => apiGet(`/walls/${code}/versions`, versionsResponseSchema),
    enabled,
  });
}
