import type { LayerMetaDto } from '@opengraffiti/shared';

/** Modifications pas encore enregistrées sur le serveur, gardées sur l'appareil. */
export interface PendingDraft {
  wallCode: string;
  userId: string;
  layers: LayerMetaDto[];
  /** Tous les traits du document, au format binaire. */
  strokes: Uint8Array;
  savedAt: number;
}

export interface PendingStore {
  get(wallCode: string): Promise<PendingDraft | null>;
  put(draft: PendingDraft): Promise<void>;
  delete(wallCode: string): Promise<void>;
}

/** Repli en mémoire (navigation privée, IndexedDB indisponible). */
export class MemoryPendingStore implements PendingStore {
  private readonly items = new Map<string, PendingDraft>();

  get(wallCode: string): Promise<PendingDraft | null> {
    return Promise.resolve(this.items.get(wallCode) ?? null);
  }

  put(draft: PendingDraft): Promise<void> {
    this.items.set(draft.wallCode, draft);
    return Promise.resolve();
  }

  delete(wallCode: string): Promise<void> {
    this.items.delete(wallCode);
    return Promise.resolve();
  }
}

const DB_NAME = 'og-editor';
const STORE = 'pending';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error('IndexedDB indisponible.'));
    };
  });
}

/** File locale persistante (IndexedDB) : survit à une fermeture d'onglet ou une coupure réseau. */
export class IndexedDbPendingStore implements PendingStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'wallCode' });
      };
      req.onsuccess = () => {
        resolve(req.result);
      };
      req.onerror = () => {
        reject(req.error ?? new Error('IndexedDB indisponible.'));
      };
    });
    return this.db;
  }

  async get(wallCode: string): Promise<PendingDraft | null> {
    const db = await this.open();
    const value = (await request(db.transaction(STORE).objectStore(STORE).get(wallCode))) as
      PendingDraft | undefined;
    return value ?? null;
  }

  async put(draft: PendingDraft): Promise<void> {
    const db = await this.open();
    await request(db.transaction(STORE, 'readwrite').objectStore(STORE).put(draft));
  }

  async delete(wallCode: string): Promise<void> {
    const db = await this.open();
    await request(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(wallCode));
  }
}

/** IndexedDB si disponible, mémoire sinon. */
export function createPendingStore(): PendingStore {
  return typeof indexedDB === 'undefined' ? new MemoryPendingStore() : new IndexedDbPendingStore();
}
