import {
  API_PREFIX,
  type DraftSaved,
  type LayerMetaDto,
  draftResponseSchema,
  draftSavedSchema,
  myDraftsResponseSchema,
} from '@opengraffiti/shared';
import { useQuery } from '@tanstack/react-query';
import { ApiRequestError, apiGet } from './client';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function binary(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(`${API_PREFIX}${path}`, { credentials: 'same-origin' });
  if (!response.ok) throw new ApiRequestError(response.status, 'NOT_FOUND', 'Fichier introuvable.');
  return new Uint8Array(await response.arrayBuffer());
}

async function send(
  method: 'PATCH' | 'PUT',
  path: string,
  body: unknown,
  keepalive: boolean,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      // À la fermeture de la page, la requête doit pouvoir partir après le déchargement.
      keepalive,
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Impossible de joindre le serveur.');
  }
  const payload: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = (
      payload as {
        error?: { code?: string; message?: string; details?: Record<string, unknown> };
      } | null
    )?.error;
    throw new ApiRequestError(
      response.status,
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? 'Erreur du serveur.',
      error?.details ?? {},
    );
  }
  return payload;
}

/** Au-delà, `keepalive` est refusé par les navigateurs (64 Kio par requête). */
const KEEPALIVE_MAX = 60_000;

export const draftApi = {
  get: (wallCode: string) => apiGet(`/walls/${wallCode}/draft`, draftResponseSchema),
  strokes: (wallCode: string) => binary(`/walls/${wallCode}/draft/strokes`),
  snapshot: (wallCode: string, slot: number) =>
    binary(`/walls/${wallCode}/draft/snapshots/${String(slot)}`),
  strokesById: (draftId: string) => binary(`/me/drafts/${draftId}/strokes`),

  async save(
    wallCode: string,
    body: {
      token: string;
      version: number;
      keep: number;
      strokes: Uint8Array;
      layers: LayerMetaDto[];
    },
    unloading = false,
  ): Promise<DraftSaved> {
    const json = { ...body, strokes: toBase64(body.strokes) };
    const keepalive = unloading && json.strokes.length < KEEPALIVE_MAX;
    return draftSavedSchema.parse(await send('PATCH', `/walls/${wallCode}/draft`, json, keepalive));
  },

  async saveSnapshot(
    wallCode: string,
    slot: number,
    body: { token: string; version: number; slotStrokeCount: number; data: Uint8Array },
  ): Promise<void> {
    await send(
      'PUT',
      `/walls/${wallCode}/draft/snapshots/${String(slot)}`,
      { ...body, data: toBase64(body.data) },
      false,
    );
  },
};

export function useMyDrafts(enabled: boolean) {
  return useQuery({
    queryKey: ['me', 'drafts'],
    queryFn: () => apiGet('/me/drafts', myDraftsResponseSchema),
    enabled,
  });
}
