/// <reference lib="webworker" />
import { createRaster, renderStroke } from '@opengraffiti/brush-engine';
import { type LayerMetaDto, type Stroke, decodeStrokes } from '@opengraffiti/shared';
import { inflateSync } from 'fflate';
import { EditorDocument, SNAPSHOT_EVERY } from '../editor/document';

/**
 * Rendu lourd hors du fil principal, pour ne jamais figer l'interface :
 * - `export` : image finale en PNG ;
 * - `replay` : calques d'un brouillon reconstruits depuis leurs instantanés et leurs traits.
 * Les traits arrivent au format binaire compact, les pixels repartent transférés (sans copie).
 */
export interface SnapshotInput {
  slot: number;
  slotStrokeCount: number;
  /** Pixels RGBA du calque, compressés (deflate). */
  data: Uint8Array;
}

export type RenderRequest =
  | { kind: 'export'; width: number; height: number; layers: LayerMetaDto[]; strokes: Uint8Array }
  | {
      kind: 'replay';
      width: number;
      height: number;
      strokes: Uint8Array;
      snapshots: SnapshotInput[];
    };

export interface ReplayResult {
  strokes: Stroke[];
  rasters: { slot: number; data: Uint8ClampedArray<ArrayBuffer> }[];
  checkpoints: { slot: number; slotCount: number; data: Uint8ClampedArray<ArrayBuffer> }[];
}

export type RenderResponse =
  | { ok: true; kind: 'export'; png: Blob }
  | { ok: true; kind: 'replay'; result: ReplayResult }
  | { ok: false; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

/** Rejoue chaque calque depuis son instantané éventuel, en gardant un point de reprise tous les 50 traits. */
export function replay(
  width: number,
  height: number,
  strokes: Stroke[],
  snapshots: readonly SnapshotInput[],
): ReplayResult {
  const bySlot = new Map<number, Stroke[]>();
  for (const stroke of strokes)
    bySlot.set(stroke.layer, [...(bySlot.get(stroke.layer) ?? []), stroke]);
  const rasters: ReplayResult['rasters'] = [];
  const checkpoints: ReplayResult['checkpoints'] = [];
  for (const [slot, list] of bySlot) {
    const raster = createRaster(width, height);
    const snapshot = snapshots.find((s) => s.slot === slot && s.slotStrokeCount <= list.length);
    let start = 0;
    if (snapshot !== undefined) {
      const pixels = inflateSync(snapshot.data);
      if (pixels.length === raster.data.length) {
        raster.data.set(pixels);
        start = snapshot.slotStrokeCount;
      }
    }
    const lastCheckpoint = Math.floor(list.length / SNAPSHOT_EVERY) * SNAPSHOT_EVERY;
    if (lastCheckpoint > 0 && lastCheckpoint === start) {
      checkpoints.push({ slot, slotCount: start, data: new Uint8ClampedArray(raster.data) });
    }
    for (let i = start; i < list.length; i++) {
      const stroke = list[i];
      if (stroke !== undefined) renderStroke(raster, stroke);
      if (i + 1 === lastCheckpoint && lastCheckpoint > start) {
        checkpoints.push({
          slot,
          slotCount: lastCheckpoint,
          data: new Uint8ClampedArray(raster.data),
        });
      }
    }
    rasters.push({ slot, data: raster.data });
  }
  return { strokes, rasters, checkpoints };
}

async function exportPng(request: Extract<RenderRequest, { kind: 'export' }>): Promise<Blob> {
  const { width, height, layers, strokes } = request;
  const doc = new EditorDocument(
    width,
    height,
    layers.map((l) => ({ ...l, locked: false })),
  );
  for (const stroke of decodeStrokes(strokes)) doc.addStroke(stroke);
  const flat = doc.flatten();
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('Rendu hors écran indisponible.');
  ctx.putImageData(new ImageData(flat.data, width, height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

scope.onmessage = (event: MessageEvent<RenderRequest>) => {
  const request = event.data;
  void (async () => {
    try {
      if (request.kind === 'export') {
        scope.postMessage({
          ok: true,
          kind: 'export',
          png: await exportPng(request),
        } satisfies RenderResponse);
        return;
      }
      const result = replay(
        request.width,
        request.height,
        decodeStrokes(request.strokes),
        request.snapshots,
      );
      const transfer = [
        ...result.rasters.map((r) => r.data.buffer),
        ...result.checkpoints.map((c) => c.data.buffer),
      ];
      scope.postMessage({ ok: true, kind: 'replay', result } satisfies RenderResponse, transfer);
    } catch (error) {
      scope.postMessage({
        ok: false,
        message: error instanceof Error ? error.message : 'Rendu impossible.',
      } satisfies RenderResponse);
    }
  })();
};
