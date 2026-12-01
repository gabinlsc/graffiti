import {
  type GraffDetail,
  graffDetailSchema,
  graffListSchema,
  likeResponseSchema,
  profileSchema,
  randomWallSchema,
  API_PREFIX,
} from '@opengraffiti/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiRequestError, apiGet, apiPost } from './client';

export const socialKeys = {
  graff: (id: string) => ['graff', id] as const,
  profile: (pseudo: string) => ['profile', pseudo.toLowerCase()] as const,
  explore: (kind: 'latest' | 'top') => ['explore', kind] as const,
};

export function useGraff(id: string | null) {
  return useQuery({
    queryKey: socialKeys.graff(id ?? ''),
    queryFn: () => apiGet(`/graffs/${id ?? ''}`, graffDetailSchema),
    enabled: id !== null,
  });
}

/** J'aime avec mise à jour immédiate de l'affichage, annulée si le serveur refuse. */
export function useToggleLike(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (liked: boolean) => {
      if (liked) return apiPost(`/graffs/${id}/like`, undefined, likeResponseSchema);
      const response = await fetch(`${API_PREFIX}/graffs/${id}/like`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok)
        throw new ApiRequestError(response.status, 'INTERNAL_ERROR', 'Action impossible.');
      return likeResponseSchema.parse(await response.json());
    },
    onMutate: (liked) => {
      const previous = client.getQueryData<GraffDetail>(socialKeys.graff(id));
      if (previous !== undefined) {
        client.setQueryData<GraffDetail>(socialKeys.graff(id), {
          ...previous,
          likedByMe: liked,
          likeCount: previous.likeCount + (liked ? 1 : -1),
        });
      }
      return { previous };
    },
    onError: (_error, _liked, context) => {
      if (context?.previous !== undefined)
        client.setQueryData(socialKeys.graff(id), context.previous);
    },
    onSuccess: (result) => {
      client.setQueryData<GraffDetail>(socialKeys.graff(id), (old) =>
        old === undefined ? old : { ...old, likedByMe: result.liked, likeCount: result.likeCount },
      );
    },
  });
}

export function useProfile(pseudo: string) {
  return useQuery({
    queryKey: socialKeys.profile(pseudo),
    queryFn: () => apiGet(`/users/${pseudo}`, profileSchema),
  });
}

export function useUpdateBio(pseudo: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (bio: string) => {
      const response = await fetch(`${API_PREFIX}/me`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bio }),
      });
      if (!response.ok)
        throw new ApiRequestError(
          response.status,
          'VALIDATION_FAILED',
          'Bio refusée (280 caractères au plus).',
        );
    },
    onSuccess: () => client.invalidateQueries({ queryKey: socialKeys.profile(pseudo) }),
  });
}

export function useExplore(kind: 'latest' | 'top') {
  return useQuery({
    queryKey: socialKeys.explore(kind),
    queryFn: () => apiGet(`/explore/${kind}`, graffListSchema),
  });
}

export function randomFreeWall() {
  return apiGet('/explore/random-free-wall', randomWallSchema);
}

export async function timelapseStrokes(id: string): Promise<Uint8Array> {
  const response = await fetch(`${API_PREFIX}/graffs/${id}/timelapse`);
  if (!response.ok)
    throw new ApiRequestError(response.status, 'NOT_FOUND', 'Time-lapse indisponible.');
  return new Uint8Array(await response.arrayBuffer());
}
