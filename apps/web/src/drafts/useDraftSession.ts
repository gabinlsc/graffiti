import {
  DRAFT_TIMING,
  type FloorWall,
  type LockGrant,
  type Stroke,
  decodeStrokes,
  encodeStrokes,
} from '@opengraffiti/shared';
import { deflate } from 'fflate';
import { useCallback, useEffect, useRef, useState } from 'react';
import { draftApi } from '../api/drafts';
import { EditorDocument } from '../editor/document';
import { replayDraft } from '../editor/renderWorker';
import { useEditor } from '../editor/store';
import { DraftSync, type SyncStatus } from './draftSync';
import { type PendingStore, createPendingStore } from './pendingStore';
import { type Recovery, compareWithServer } from './recovery';

/** Messages entre onglets du même navigateur, à propos d'un mur ouvert. */
type TabMessage =
  { type: 'editing'; wallCode: string; version: number } | { type: 'pending'; wallCode: string };

const CHANNEL = 'og-editor';

function compress(data: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    deflate(data, { level: 6 }, (error, result) => {
      if (error === null) resolve(result);
      else reject(error);
    });
  });
}

async function loadDocument(wall: FloorWall, store: PendingStore, userId: string) {
  const { draft } = await draftApi.get(wall.code);
  let doc: EditorDocument;
  let serverStrokes: Stroke[] = [];
  if (draft === null) {
    doc = new EditorDocument(wall.canvasW, wall.canvasH);
  } else {
    const strokes = await draftApi.strokes(wall.code);
    serverStrokes = decodeStrokes(strokes);
    const snapshots = await Promise.all(
      draft.snapshots.map(async (s) => ({
        slot: s.slot,
        slotStrokeCount: s.slotStrokeCount,
        data: await draftApi.snapshot(wall.code, s.slot).catch(() => null),
      })),
    );
    // Le rendu complet se fait dans un Web Worker : l'interface reste disponible.
    const result = await replayDraft(
      wall.canvasW,
      wall.canvasH,
      strokes,
      snapshots.flatMap((s) => (s.data === null ? [] : [{ ...s, data: s.data }])),
    );
    doc = EditorDocument.restore(
      wall.canvasW,
      wall.canvasH,
      draft.layers,
      result.strokes,
      new Map(result.rasters.map((r) => [r.slot, r.data])),
      result.checkpoints,
    );
  }
  const pending = await store.get(wall.code).catch(() => null);
  let recovery: Recovery = { kind: 'none' };
  if (pending !== null && pending.userId === userId) {
    recovery = compareWithServer(serverStrokes, decodeStrokes(pending.strokes));
    if (recovery.kind === 'none') await store.delete(wall.code).catch(() => undefined);
  }
  return { doc, savedCount: serverStrokes.length, recovery };
}

/**
 * Session d'édition d'un mur : chargement du brouillon, sauvegarde automatique toutes les
 * 10 s et à la fermeture, instantanés de calques toutes les 2 min, file hors ligne,
 * coordination entre onglets et récupération des traits restés sur l'appareil.
 */
export function useDraftSession(
  wall: FloorWall | undefined,
  grant: LockGrant | null,
  userId: string,
  onRevoked: () => void,
) {
  const [doc, setDoc] = useState<EditorDocument | null>(null);
  const [status, setStatus] = useState<SyncStatus>('saved');
  const [recovery, setRecovery] = useState<Recovery>({ kind: 'none' });
  const [loadError, setLoadError] = useState<string | null>(null);
  const sync = useRef<DraftSync | null>(null);
  const grantRef = useRef(grant);
  const store = useRef<PendingStore>(createPendingStore());
  const channel = useRef<BroadcastChannel | null>(null);
  const snapshotCounts = useRef(new Map<number, number>());
  const revokedRef = useRef(onRevoked);
  const bump = useEditor((s) => s.bump);

  useEffect(() => {
    grantRef.current = grant;
    revokedRef.current = onRevoked;
  });

  const startSync = useCallback(
    (document: EditorDocument, savedCount: number, stablePrefix?: number) => {
      if (wall === undefined) return;
      sync.current = new DraftSync({
        wallCode: wall.code,
        userId,
        savedCount,
        ...(stablePrefix !== undefined && { stablePrefix }),
        source: { strokes: () => document.strokes, layers: () => document.layers },
        pending: store.current,
        onStatus: setStatus,
        onRevoked: () => {
          channel.current?.postMessage({
            type: 'pending',
            wallCode: wall.code,
          } satisfies TabMessage);
          revokedRef.current();
        },
        transport: {
          save: (delta, unloading) => {
            const current = grantRef.current;
            if (current === null) return Promise.reject(new Error('Aucune réservation.'));
            return draftApi.save(
              wall.code,
              { token: current.token, version: current.version, ...delta },
              unloading,
            );
          },
        },
      });
    },
    [wall, userId],
  );

  // Chargement du brouillon, une fois le mur réservé.
  const held = grant !== null;
  useEffect(() => {
    if (!held || wall === undefined || doc !== null) return;
    let cancelled = false;
    loadDocument(wall, store.current, userId).then(
      (loaded) => {
        if (cancelled) return;
        setDoc(loaded.doc);
        setRecovery(loaded.recovery);
        startSync(loaded.doc, loaded.savedCount);
      },
      (error: unknown) => {
        if (!cancelled)
          setLoadError(error instanceof Error ? error.message : 'Brouillon illisible.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [held, wall, doc, userId, startSync]);

  // Sauvegarde automatique, à la fermeture, au retour du réseau.
  useEffect(() => {
    if (doc === null) return;
    const timer = window.setInterval(() => void sync.current?.flush(), DRAFT_TIMING.autosaveMs);
    const onHide = () => {
      if (document.visibilityState === 'hidden') void sync.current?.flush(true);
    };
    const onPageHide = () => void sync.current?.flush(true);
    const onOnline = () => void sync.current?.flush();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (sync.current?.dirty === true) event.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('beforeunload', onBeforeUnload);
      void sync.current?.flush(true);
    };
  }, [doc]);

  // Instantanés des calques modifiés, une fois leurs traits enregistrés.
  useEffect(() => {
    if (doc === null || wall === undefined) return;
    const timer = window.setInterval(() => {
      const current = grantRef.current;
      if (current === null || sync.current?.dirty !== false) return;
      for (const layer of doc.layers) {
        const count = doc.strokes.filter((s) => s.layer === layer.slot).length;
        if (count === 0 || snapshotCounts.current.get(layer.slot) === count) continue;
        snapshotCounts.current.set(layer.slot, count);
        void compress(new Uint8Array(doc.raster(layer.slot).data.buffer))
          .then((data) =>
            draftApi.saveSnapshot(wall.code, layer.slot, {
              token: current.token,
              version: current.version,
              slotStrokeCount: count,
              data,
            }),
          )
          .catch(() => {
            // Un instantané manqué n'est pas grave : il sera repris au tour suivant.
            snapshotCounts.current.delete(layer.slot);
          });
      }
    }, DRAFT_TIMING.snapshotMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [doc, wall]);

  // Coordination entre onglets : un onglet qui reprend le mur fait taire l'autre aussitôt.
  useEffect(() => {
    if (wall === undefined || grant === null || typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(CHANNEL);
    channel.current = bc;
    bc.postMessage({
      type: 'editing',
      wallCode: wall.code,
      version: grant.version,
    } satisfies TabMessage);
    bc.onmessage = (event: MessageEvent<TabMessage>) => {
      const message = event.data;
      if (message.wallCode !== wall.code) return;
      if (message.type === 'editing' && message.version > grant.version) {
        void sync.current?.stop().then(() => {
          bc.postMessage({ type: 'pending', wallCode: wall.code } satisfies TabMessage);
        });
      }
      if (message.type === 'pending' && doc !== null) {
        void store.current.get(wall.code).then((pending) => {
          if (pending?.userId !== userId) return;
          setRecovery(compareWithServer(doc.strokes, decodeStrokes(pending.strokes)));
        });
      }
    };
    return () => {
      bc.close();
      channel.current = null;
    };
  }, [wall, grant, doc, userId]);

  const noteChange = useCallback(() => {
    sync.current?.noteChange();
  }, []);

  /** Accepte la version retrouvée sur l'appareil. */
  const acceptRecovery = useCallback(async () => {
    if (doc === null || wall === undefined) return;
    if (recovery.kind === 'append') {
      for (const stroke of recovery.extra) doc.addStroke(stroke);
      bump();
      sync.current?.noteChange();
      void sync.current?.flush();
    } else if (recovery.kind === 'replace') {
      const result = await replayDraft(
        wall.canvasW,
        wall.canvasH,
        encodeStrokes(recovery.strokes),
        [],
      );
      const replaced = EditorDocument.restore(
        wall.canvasW,
        wall.canvasH,
        doc.layers,
        result.strokes,
        new Map(result.rasters.map((r) => [r.slot, r.data])),
        result.checkpoints,
      );
      const serverCount = doc.strokes.length;
      setDoc(replaced);
      startSync(replaced, serverCount, recovery.prefix);
      sync.current?.noteChange();
      void sync.current?.flush();
    }
    setRecovery({ kind: 'none' });
  }, [doc, wall, recovery, bump, startSync]);

  const dismissRecovery = useCallback(() => {
    if (wall !== undefined) void store.current.delete(wall.code).catch(() => undefined);
    setRecovery({ kind: 'none' });
  }, [wall]);

  /** Verrou perdu : on arrête d'enregistrer, le travail reste sur l'appareil. */
  const stop = useCallback(async () => {
    await sync.current?.stop();
    if (wall !== undefined)
      channel.current?.postMessage({ type: 'pending', wallCode: wall.code } satisfies TabMessage);
  }, [wall]);

  const flush = useCallback(async () => {
    await sync.current?.flush();
  }, []);

  /** Tout est-il enregistré sur le serveur ? (indispensable avant de publier) */
  const isSynced = useCallback(() => sync.current?.dirty === false, []);

  /** Graff publié : le brouillon n'existe plus, rien à garder sur l'appareil. */
  const finish = useCallback(async () => {
    await sync.current?.stop();
    if (wall !== undefined) await store.current.delete(wall.code).catch(() => undefined);
  }, [wall]);

  return {
    doc,
    status,
    recovery,
    loadError,
    noteChange,
    acceptRecovery,
    dismissRecovery,
    stop,
    flush,
    isSynced,
    finish,
  };
}
