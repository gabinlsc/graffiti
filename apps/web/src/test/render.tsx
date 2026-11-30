import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { createQueryClient } from '../app/queryClient';
import { routes } from '../app/routes';

/** Affiche l'application complète sur une URL donnée, sans nouvelle tentative réseau. */
export function renderAt(url: string) {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

type Handler = (init: RequestInit | undefined) => Response;

export interface ApiCall {
  method: string;
  path: string;
  /** Corps JSON décodé, ou null. */
  body: unknown;
}

/** Remplace fetch par des réponses définies par route (« POST /auth/login ») et enregistre les appels. */
export function mockApi(handlers: Record<string, Handler>): ApiCall[] {
  const calls: ApiCall[] = [];
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const raw = input instanceof URL ? input.href : typeof input === 'string' ? input : input.url;
    const path = raw.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ method, path, body });
    const key = `${method} ${path}`;
    const handler = handlers[key];
    return Promise.resolve(
      handler === undefined
        ? Response.json(
            { error: { code: 'NOT_FOUND', message: key, details: {} } },
            { status: 404 },
          )
        : handler(init),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

export const anonymous = () => Response.json({ user: null });

export const userPayload = {
  id: 'u1',
  pseudo: 'street_nacre',
  email: 'nacre@exemple.test',
  emailVerified: false,
  role: 'USER',
  createdAt: '2026-06-01T10:00:00.000Z',
};
