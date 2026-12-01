/// <reference lib="webworker" />
import { decodeStrokes } from '@opengraffiti/shared';
import { EditorDocument, type LayerMeta } from '../editor/document';

/**
 * Rendu lourd hors du fil principal : rejouer tous les traits d'un mur (export, ouverture
 * d'un brouillon) sans figer l'interface. Les traits arrivent au format binaire compact.
 */
export interface RenderRequest {
  width: number;
  height: number;
  layers: LayerMeta[];
  strokes: Uint8Array;
}

export type RenderResponse = { ok: true; png: Blob } | { ok: false; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<RenderRequest>) => {
  const { width, height, layers, strokes } = event.data;
  void (async () => {
    try {
      const doc = new EditorDocument(width, height, layers);
      // Le calque est-il verrouillé ? Peu importe ici : on rejoue l'historique tel quel.
      doc.layers = doc.layers.map((l) => ({ ...l, locked: false }));
      for (const stroke of decodeStrokes(strokes)) doc.addStroke(stroke);
      const flat = doc.flatten();
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('Rendu hors écran indisponible.');
      ctx.putImageData(new ImageData(flat.data, width, height), 0, 0);
      const png = await canvas.convertToBlob({ type: 'image/png' });
      scope.postMessage({ ok: true, png } satisfies RenderResponse);
    } catch (error) {
      scope.postMessage({
        ok: false,
        message: error instanceof Error ? error.message : 'Rendu impossible.',
      } satisfies RenderResponse);
    }
  })();
};
