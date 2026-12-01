import {
  type LoginBody,
  type MeUser,
  type RegisterBody,
  authResponseSchema,
  meResponseSchema,
} from '@opengraffiti/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { reconnectSocket } from '../realtime/socket';
import { apiGet, apiPost, apiSend } from './client';

const ME_KEY = ['me'] as const;

/** Utilisateur connecté (null pour un visiteur). */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => (await apiGet('/me', meResponseSchema)).user,
    staleTime: 60_000,
  });
}

function useSetMe() {
  const client = useQueryClient();
  return (user: MeUser | null) => {
    client.setQueryData(ME_KEY, user);
    // La connexion temps réel s'authentifie au démarrage : on la rouvre avec la nouvelle session.
    reconnectSocket();
  };
}

export function useLogin() {
  const setMe = useSetMe();
  return useMutation({
    mutationFn: (body: LoginBody) => apiPost('/auth/login', body, authResponseSchema),
    onSuccess: ({ user }) => {
      setMe(user);
    },
  });
}

export function useRegister() {
  const setMe = useSetMe();
  return useMutation({
    mutationFn: (body: RegisterBody) => apiPost('/auth/register', body, authResponseSchema),
    onSuccess: ({ user }) => {
      setMe(user);
    },
  });
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiSend('POST', '/auth/logout'),
    onSuccess: () => {
      client.setQueryData(ME_KEY, null);
      reconnectSocket();
      void client.invalidateQueries();
    },
  });
}

export function useVerifyEmail() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => apiSend('POST', '/auth/verify-email', { token }),
    onSuccess: () => client.invalidateQueries({ queryKey: ME_KEY }),
  });
}

export function useResendVerification() {
  return useMutation({ mutationFn: () => apiSend('POST', '/auth/resend-verification') });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (email: string) => apiSend('POST', '/auth/forgot-password', { email }),
  });
}

export function useResetPassword() {
  const setMe = useSetMe();
  return useMutation({
    mutationFn: (body: { token: string; password: string }) =>
      apiSend('POST', '/auth/reset-password', body),
    onSuccess: () => {
      setMe(null);
    },
  });
}
