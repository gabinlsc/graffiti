import { encodeStrokes } from '@opengraffiti/shared';
import type { RenderRequest, RenderResponse } from '../workers/render.worker';
import type { EditorDocument } from './document';

/**
 * Exporte l'image finale (sans l'esquisse) en PNG. Le rendu complet se fait dans un
 * Web Worker : l'interface reste fluide même avec des milliers de traits.
 */
export function exportPng(doc: EditorDocument): Promise<Blob> {
  const worker = new Worker(new URL('../workers/render.worker.ts', import.meta.url), {
    type: 'module',
  });
  const strokes = encodeStrokes(doc.strokes);
  const request: RenderRequest = {
    width: doc.width,
    height: doc.height,
    layers: doc.layers,
    strokes,
  };
  return new Promise<Blob>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<RenderResponse>) => {
      worker.terminate();
      if (event.data.ok) resolve(event.data.png);
      else reject(new Error(event.data.message));
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('Le rendu de l’image a échoué.'));
    };
    worker.postMessage(request, [strokes.buffer]);
  });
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
