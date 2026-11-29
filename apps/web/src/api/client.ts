import { API_PREFIX, apiErrorSchema } from '@opengraffiti/shared';
import type { z } from 'zod';

/** Erreur renvoyée par l'API, avec son code stable. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/**
 * Appelle l'API et valide la réponse avec le schéma partagé.
 * Une réponse non conforme est traitée comme une erreur : on ne fait pas confiance au format.
 */
export async function apiGet<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Impossible de joindre le serveur.');
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsedError = apiErrorSchema.safeParse(payload);
    if (parsedError.success) {
      const { code, message } = parsedError.data.error;
      throw new ApiRequestError(response.status, code, message);
    }
    throw new ApiRequestError(response.status, 'INTERNAL_ERROR', 'Réponse inattendue du serveur.');
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiRequestError(response.status, 'INTERNAL_ERROR', 'Réponse inattendue du serveur.');
  }
  return parsed.data;
}
