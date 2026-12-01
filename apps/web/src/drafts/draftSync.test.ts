import {
  type DraftSaved,
  type LayerMetaDto,
  type Stroke,
  decodeStrokes,
  quantizeStroke,
} from '@opengraffiti/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../api/client';
import { DraftSync, type SyncStatus } from './draftSync';
import { MemoryPendingStore } from './pendingStore';

const LAYERS: LayerMetaDto[] = [
  {
    slot: 0,
    name: 'Calque 1',
    visible: true,
    locked: false,
    opacity: 1,
    blend: 'normal',
    sketch: false,
  },
];

function stroke(seed: number): Stroke {
  return quantizeStroke({
    tool: 'marker',
    layer: 0,
    seed,
    color: [1, 2, 3],
    size: 4,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [{ x: seed, y: 1, p: 0.5, t: 0 }],
  });
}

/** Faux serveur : applique keep + ajouts, comme l'API. */
function setup(initial: Stroke[] = []) {
  const server: Stroke[] = [...initial];
  const doc: Stroke[] = [...initial];
  let layers = LAYERS;
  const statuses: SyncStatus[] = [];
  const failures: Error[] = [];
  const calls: { keep: number; added: number[] }[] = [];
  const transport = {
    save: vi.fn((delta: { keep: number; strokes: Uint8Array }): Promise<DraftSaved> => {
      const failure = failures.shift();
      if (failure !== undefined) return Promise.reject(failure);
      const added = decodeStrokes(delta.strokes);
      calls.push({ keep: delta.keep, added: added.map((s) => s.seed) });
      if (delta.keep > server.length) {
        return Promise.reject(
          new ApiRequestError(409, 'DRAFT_CONFLICT', 'décalage', { strokeCount: server.length }),
        );
      }
      server.splice(delta.keep, server.length - delta.keep, ...added);
      return Promise.resolve({ strokeCount: server.length, updatedAt: '2026-06-01T10:00:00.000Z' });
    }),
  };
  const pending = new MemoryPendingStore();
  const onRevoked = vi.fn();
  const sync = new DraftSync({
    wallCode: 'B1-F00-Z01-W01',
    userId: 'u1',
    savedCount: initial.length,
    transport,
    source: { strokes: () => doc, layers: () => layers },
    pending,
    onStatus: (s) => statuses.push(s),
    onRevoked,
  });
  return {
    sync,
    server,
    doc,
    statuses,
    failures,
    calls,
    pending,
    onRevoked,
    setLayers: (l: LayerMetaDto[]) => {
      layers = l;
    },
  };
}

describe('DraftSync', () => {
  it('n’envoie rien tant que rien n’a changé', async () => {
    const { sync, calls } = setup([stroke(1)]);
    await sync.flush();
    expect(calls).toEqual([]);
    expect(sync.current).toBe('saved');
  });

  it('envoie seulement les nouveaux traits', async () => {
    const { sync, doc, server, calls, statuses } = setup([stroke(1)]);
    doc.push(stroke(2), stroke(3));
    sync.noteChange();
    await sync.flush();
    expect(calls).toEqual([{ keep: 1, added: [2, 3] }]);
    expect(server.map((s) => s.seed)).toEqual([1, 2, 3]);
    expect(statuses).toEqual(['dirty', 'saving', 'saved']);
  });

  it('reporte les annulations par un préfixe plus court', async () => {
    const { sync, doc, server, calls } = setup([stroke(1), stroke(2), stroke(3)]);
    doc.pop();
    doc.pop();
    sync.noteChange();
    doc.push(stroke(9));
    sync.noteChange();
    await sync.flush();
    expect(calls).toEqual([{ keep: 1, added: [9] }]);
    expect(server.map((s) => s.seed)).toEqual([1, 9]);
  });

  it('enregistre un changement de calques même sans nouveau trait', async () => {
    const { sync, calls, setLayers } = setup([stroke(1)]);
    setLayers([{ ...LAYERS[0], name: 'Fond' } as LayerMetaDto]);
    sync.noteChange();
    await sync.flush();
    expect(calls).toEqual([{ keep: 1, added: [] }]);
  });

  it('garde le travail sur l’appareil hors ligne, puis le renvoie à la reconnexion', async () => {
    const { sync, doc, server, failures, pending, statuses } = setup();
    doc.push(stroke(1));
    sync.noteChange();
    failures.push(new ApiRequestError(0, 'NETWORK_ERROR', 'hors ligne'));
    await sync.flush();
    expect(sync.current).toBe('offline');
    const local = await pending.get('B1-F00-Z01-W01');
    expect(decodeStrokes(local?.strokes ?? new Uint8Array()).map((s) => s.seed)).toEqual([1]);

    await sync.flush();
    expect(server.map((s) => s.seed)).toEqual([1]);
    expect(await pending.get('B1-F00-Z01-W01')).toBeNull();
    expect(statuses.at(-1)).toBe('saved');
  });

  it('repart de ce que le serveur a vraiment après un conflit', async () => {
    const { sync, doc, server, calls } = setup([stroke(1), stroke(2)]);
    server.length = 1; // le serveur a perdu un enregistrement
    doc.push(stroke(3));
    sync.noteChange();
    await sync.flush();
    expect(sync.current).toBe('dirty');
    await sync.flush();
    expect(calls.at(-1)).toEqual({ keep: 1, added: [2, 3] });
    expect(server.map((s) => s.seed)).toEqual([1, 2, 3]);
  });

  it('s’arrête et garde les traits localement quand le verrou est perdu', async () => {
    const { sync, doc, failures, pending, onRevoked } = setup();
    doc.push(stroke(1));
    sync.noteChange();
    failures.push(new ApiRequestError(409, 'LOCK_INVALID', 'perdu'));
    await sync.flush();
    expect(onRevoked).toHaveBeenCalledOnce();
    expect(sync.current).toBe('stopped');
    expect(await pending.get('B1-F00-Z01-W01')).not.toBeNull();
    doc.push(stroke(2));
    sync.noteChange();
    await sync.flush();
    expect(sync.current).toBe('stopped');
  });

  it('signale une erreur du serveur sans perdre le travail', async () => {
    const { sync, doc, failures, pending } = setup();
    doc.push(stroke(1));
    sync.noteChange();
    failures.push(new ApiRequestError(500, 'INTERNAL_ERROR', 'panne'));
    await sync.flush();
    expect(sync.current).toBe('error');
    expect(await pending.get('B1-F00-Z01-W01')).not.toBeNull();
  });

  it('ne lance qu’une sauvegarde à la fois et rattrape ce qui a été peint pendant l’envoi', async () => {
    const { sync, doc, server } = setup();
    doc.push(stroke(1));
    sync.noteChange();
    const first = sync.flush();
    doc.push(stroke(2));
    sync.noteChange();
    void sync.flush();
    await first;
    await vi.waitFor(() => {
      expect(server.map((s) => s.seed)).toEqual([1, 2]);
    });
  });

  it('peut s’arrêter volontairement en gardant le travail', async () => {
    const { sync, doc, pending } = setup();
    doc.push(stroke(1));
    sync.noteChange();
    await sync.stop();
    expect(sync.current).toBe('stopped');
    expect(await pending.get('B1-F00-Z01-W01')).not.toBeNull();
  });
});
