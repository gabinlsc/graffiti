import {
  type BanBody,
  type ModerationDecisionBody,
  type ReportBody,
  type RoleChangeBody,
  auditLogSchema,
  moderatedUserListSchema,
  moderationQueueSchema,
  reportResponseSchema,
} from '@opengraffiti/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buildingKeys } from './building';
import { apiGet, apiPost, apiSend } from './client';
import { socialKeys } from './social';

export const moderationKeys = {
  queue: ['moderation', 'queue'] as const,
  users: (query: string) => ['moderation', 'users', query] as const,
  audit: (action: string) => ['moderation', 'audit', action] as const,
};

export function useReport(versionId: string) {
  return useMutation({
    mutationFn: (body: ReportBody) =>
      apiPost(`/graffs/${versionId}/report`, body, reportResponseSchema),
  });
}

export function useModerationQueue() {
  return useQuery({
    queryKey: moderationKeys.queue,
    queryFn: () => apiGet('/moderation/queue', moderationQueueSchema),
  });
}

export function useDecision() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, ...body }: ModerationDecisionBody & { versionId: string }) =>
      apiSend('POST', `/moderation/graffs/${versionId}/decision`, body),
    onSuccess: (_result, { versionId }) => {
      void client.invalidateQueries({ queryKey: moderationKeys.queue });
      void client.invalidateQueries({ queryKey: socialKeys.graff(versionId) });
      void client.invalidateQueries({ queryKey: buildingKeys.summary });
      void client.invalidateQueries({ queryKey: ['wall'] });
    },
  });
}

export function useModeratedUsers(query: string) {
  return useQuery({
    queryKey: moderationKeys.users(query),
    queryFn: () =>
      apiGet(`/moderation/users?q=${encodeURIComponent(query)}`, moderatedUserListSchema),
  });
}

type UserAction =
  | ({ kind: 'ban'; pseudo: string } & BanBody)
  | { kind: 'unban'; pseudo: string; note: string }
  | ({ kind: 'role'; pseudo: string } & RoleChangeBody);

/** Suspension, levée de suspension ou changement de rôle : la liste des comptes est relue. */
export function useUserAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: UserAction) => {
      const path = `/moderation/users/${encodeURIComponent(action.pseudo)}`;
      switch (action.kind) {
        case 'ban':
          return apiSend('POST', `${path}/ban`, { days: action.days, reason: action.reason });
        case 'unban':
          return apiSend('POST', `${path}/unban`, { note: action.note });
        case 'role':
          return apiSend('PUT', `/admin/users/${encodeURIComponent(action.pseudo)}/role`, {
            role: action.role,
            note: action.note,
          });
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['moderation', 'users'] }),
  });
}

export function useAuditLog(action: string) {
  return useInfiniteQuery({
    queryKey: moderationKeys.audit(action),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (pageParam !== null) params.set('before', pageParam);
      if (action !== '') params.set('action', action);
      const query = params.toString();
      return apiGet(`/admin/audit${query === '' ? '' : `?${query}`}`, auditLogSchema);
    },
    getNextPageParam: (page) => page.next,
  });
}
