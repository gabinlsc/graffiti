import { healthResponseSchema } from '@opengraffiti/shared';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from './client';

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => apiGet('/health', healthResponseSchema),
    refetchInterval: 60_000,
  });
}
