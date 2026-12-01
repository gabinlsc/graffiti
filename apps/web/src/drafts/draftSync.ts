import {
  type DraftSaved,
  type LayerMetaDto,
  type Stroke,
  encodeStrokes,
} from '@opengraffiti/shared';
import { ApiRequestError } from '../api/client';
import type { PendingStore } from './pendingStore';

export type SyncStatus = 'saved' | 'dirty' | 'saving' | 'offline' | 'error' | 'stopped';

export interface DraftTransport {
  save(
    delta: { keep: number; strokes: Uint8Array; layers: LayerMetaDto[] },
    unloading: boolean,
  ): Promise<DraftSaved>;
}

export interface DraftSource {
  strokes(): readonly Stroke[];
  layers(): LayerMetaDto[];
}

export interface DraftSyncOptions {
  wallCode: string;
  userId: string;
  /** Nombre de traits déjà enregistrés sur le serveur à l'ouverture. */
  savedCount: number;
  /** Début du document identique au serveur, si plus court (version locale récupérée). */
  stablePrefix?: number;
  transport: DraftTransport;
  source: DraftSource;
  pending: PendingStore;
  onStatus: (status: SyncStatus) => void;
  /** Le verrou n'est plus valable : plus aucune sauvegarde n'aboutira. */
  onRevoked: () => void;
}

/**
 * Synchronisation du brouillon avec le serveur, par delta.
 *
 * On suit `serverCount` (traits enregistrés) et `stablePrefix` (plus long début de la liste
 * resté inchangé depuis la dernière sauvegarde : une annulation le raccourcit). Une sauvegarde
 * envoie « garde les `stablePrefix` premiers traits, puis ajoute ceux-ci ».
 * En cas d'échec réseau, tout le document est gardé sur l'appareil (IndexedDB) et renvoyé à la
 * reconnexion ; si le verrou est perdu, il y reste pour être proposé à la fusion ailleurs.
 */
export class DraftSync {
  private serverCount: number;
  private stablePrefix: number;
  private layersKey: string;
  private inFlight: Promise<void> | null = null;
  private again = false;
  private status: SyncStatus = 'saved';

  constructor(private readonly options: DraftSyncOptions) {
    this.serverCount = options.savedCount;
    this.stablePrefix = Math.min(options.savedCount, options.stablePrefix ?? options.savedCount);
    this.layersKey = JSON.stringify(options.source.layers());
  }

  get current(): SyncStatus {
    return this.status;
  }

  private setStatus(status: SyncStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus(status);
  }

  get dirty(): boolean {
    const count = this.options.source.strokes().length;
    return (
      count !== this.serverCount ||
      this.stablePrefix < this.serverCount ||
      JSON.stringify(this.options.source.layers()) !== this.layersKey
    );
  }

  /** À appeler après chaque changement du document (trait, annulation, calque). */
  noteChange(): void {
    if (this.status === 'stopped') return;
    this.stablePrefix = Math.min(this.stablePrefix, this.options.source.strokes().length);
    if (this.dirty && this.status !== 'saving' && this.status !== 'offline')
      this.setStatus('dirty');
  }

  /** Enregistre maintenant ce qui ne l'est pas encore (une seule sauvegarde à la fois). */
  flush(unloading = false): Promise<void> {
    if (this.status === 'stopped' || !this.dirty) return Promise.resolve();
    if (this.inFlight !== null) {
      this.again = true;
      return this.inFlight;
    }
    this.inFlight = this.saveOnce(unloading).finally(() => {
      this.inFlight = null;
      if (this.again) {
        this.again = false;
        void this.flush(unloading);
      }
    });
    return this.inFlight;
  }

  private async saveOnce(unloading: boolean): Promise<void> {
    const strokes = this.options.source.strokes();
    const layers = this.options.source.layers();
    const keep = Math.min(this.stablePrefix, this.serverCount);
    const count = strokes.length;
    this.setStatus('saving');
    try {
      const saved = await this.options.transport.save(
        { keep, strokes: encodeStrokes(strokes.slice(keep)), layers },
        unloading,
      );
      this.serverCount = saved.strokeCount;
      // Ce qui a été peint pendant l'envoi reste à enregistrer : le préfixe s'arrête là.
      this.stablePrefix = Math.min(count, this.options.source.strokes().length);
      this.layersKey = JSON.stringify(layers);
      await this.options.pending.delete(this.options.wallCode).catch(() => undefined);
      this.setStatus(this.dirty ? 'dirty' : 'saved');
    } catch (error) {
      await this.keepLocally();
      if (error instanceof ApiRequestError && error.code === 'DRAFT_CONFLICT') {
        // Le serveur a moins de traits que prévu : on repart de ce qu'il a réellement.
        const known = Number(error.details.strokeCount);
        this.serverCount = Number.isFinite(known) ? known : 0;
        this.stablePrefix = Math.min(this.stablePrefix, this.serverCount);
        this.setStatus('dirty');
        return;
      }
      if (error instanceof ApiRequestError && error.code === 'LOCK_INVALID') {
        this.setStatus('stopped');
        this.options.onRevoked();
        return;
      }
      this.setStatus(error instanceof ApiRequestError && error.status === 0 ? 'offline' : 'error');
    }
  }

  /** Garde tout le document sur l'appareil, en attendant de pouvoir l'enregistrer. */
  async keepLocally(): Promise<void> {
    try {
      await this.options.pending.put({
        wallCode: this.options.wallCode,
        userId: this.options.userId,
        layers: this.options.source.layers(),
        strokes: encodeStrokes(this.options.source.strokes()),
        savedAt: Date.now(),
      });
    } catch {
      // Stockage local indisponible : rien de plus à faire, l'état reste affiché.
    }
  }

  /** Arrête toute sauvegarde (verrou repris ailleurs) en gardant les modifications sur l'appareil. */
  async stop(): Promise<void> {
    if (this.status === 'stopped') return;
    if (this.dirty) await this.keepLocally();
    this.setStatus('stopped');
  }
}
