import { API_PREFIX, apiErrorSchema } from '@opengraffiti/shared';
import type { z } from 'zod';

/** Erreur renvoyée par l'API, avec son code stable. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

const UNEXPECTED = 'Réponse inattendue du serveur.';

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(`${API_PREFIX}${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Impossible de joindre le serveur.');
  }
}

async function readError(response: Response): Promise<ApiRequestError> {
  const payload: unknown = await response.json().catch(() => null);
  const parsed = apiErrorSchema.safeParse(payload);
  if (parsed.success) {
    const { code, message, details } = parsed.data.error;
    return new ApiRequestError(response.status, code, message, details);
  }
  return new ApiRequestError(response.status, 'INTERNAL_ERROR', UNEXPECTED);
}

/**
 * Appelle l'API et valide la réponse avec le schéma partagé.
 * Une réponse non conforme est traitée comme une erreur : on ne fait pas confiance au format.
 */
async function call<T>(
  method: string,
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
): Promise<T> {
  const response = await request(method, path, body);
  if (!response.ok) throw await readError(response);
  const payload: unknown = await response.json().catch(() => null);
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new ApiRequestError(response.status, 'INTERNAL_ERROR', UNEXPECTED);
  return parsed.data;
}

export function apiGet<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  return call('GET', path, schema);
}

export function apiPost<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
  return call('POST', path, schema, body);
}

/** Action sans contenu de réponse (204). */
export async function apiSend(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  body: unknown = {},
): Promise<void> {
  const response = await request(method, path, body);
  if (!response.ok) throw await readError(response);
}

/** Message lisible pour n'importe quelle erreur. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'Une erreur inattendue est survenue.';
}
