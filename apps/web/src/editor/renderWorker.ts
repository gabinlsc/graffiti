import { type LayerMetaDto, encodeStrokes, type Stroke } from '@opengraffiti/shared';
import type {
  RenderRequest,
  RenderResponse,
  ReplayResult,
  SnapshotInput,
} from '../workers/render.worker';

function run(request: RenderRequest, transfer: Transferable[]): Promise<RenderResponse> {
  const worker = new Worker(new URL('../workers/render.worker.ts', import.meta.url), {
    type: 'module',
  });
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<RenderResponse>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('Le rendu en arrière-plan a échoué.'));
    };
    worker.postMessage(request, transfer);
  });
}

/** Image finale (sans l'esquisse) en PNG, calculée dans un Web Worker. */
export async function exportPng(
  width: number,
  height: number,
  layers: LayerMetaDto[],
  strokes: readonly Stroke[],
): Promise<Blob> {
  const encoded = encodeStrokes(strokes);
  const response = await run({ kind: 'export', width, height, layers, strokes: encoded }, [
    encoded.buffer,
  ]);
  if (!response.ok) throw new Error(response.message);
  if (response.kind !== 'export') throw new Error('Réponse de rendu inattendue.');
  return response.png;
}

/** Calques d'un brouillon reconstruits dans un Web Worker. */
export async function replayDraft(
  width: number,
  height: number,
  strokes: Uint8Array,
  snapshots: SnapshotInput[],
): Promise<ReplayResult> {
  const response = await run({ kind: 'replay', width, height, strokes, snapshots }, [
    strokes.buffer,
    ...snapshots.map((s) => s.data.buffer),
  ]);
  if (!response.ok) throw new Error(response.message);
  if (response.kind !== 'replay') throw new Error('Réponse de rendu inattendue.');
  return response.result;
}

/** Déclenche le téléchargement d'un fichier local. */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
