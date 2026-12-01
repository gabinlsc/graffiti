import {
  type Raster,
  type Region,
  type RenderContext,
  cloneRaster,
  compositeLayers,
  createRaster,
  renderStroke,
} from '@opengraffiti/brush-engine';
import { type LayerMetaDto, STROKE_LIMITS, type Stroke } from '@opengraffiti/shared';

/**
 * Calque de l'éditeur. `slot` est l'emplacement stable (0 → 7) référencé par les traits :
 * réordonner les calques ne change que leur ordre d'affichage, jamais les traits.
 * `sketch` : calque d'esquisse, visible dans l'éditeur, jamais publié.
 */
export type LayerMeta = LayerMetaDto;

/** Instantané d'un calque après son n-ième trait, pour un undo sans tout rejouer. */
interface Snapshot {
  slotCount: number;
  raster: Raster;
}

export const SNAPSHOT_EVERY = 50;
const MAX_SNAPSHOTS_PER_SLOT = 6;
const MAX_LAYERS = STROKE_LIMITS.maxLayers;

/** Zone touchée par un trait, marges comprises (dispersion de la bombe, coulures). */
export function strokeRegion(stroke: Stroke, width: number, height: number): Region {
  if (stroke.tool === 'fill') return { x: 0, y: 0, width, height };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stroke.points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const margin = stroke.size * 2 + 4;
  const drips = stroke.tool === 'spray' ? stroke.size * 12 : 0;
  const x = Math.max(0, Math.floor(minX - margin));
  const y = Math.max(0, Math.floor(minY - margin));
  return {
    x,
    y,
    width: Math.min(width, Math.ceil(maxX + margin)) - x,
    height: Math.min(height, Math.ceil(maxY + margin + drips)) - y,
  };
}

export function defaultLayers(): LayerMeta[] {
  return [
    {
      slot: 0,
      name: 'Calque 1',
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal',
      sketch: false,
    },
    {
      slot: 7,
      name: 'Esquisse',
      visible: true,
      locked: false,
      opacity: 0.6,
      blend: 'normal',
      sketch: true,
    },
  ];
}

/**
 * Document de peinture : calques, traits et historique. Indépendant du DOM.
 * L'historique est la liste des traits ; annuler = reconstruire le calque concerné depuis
 * son dernier instantané (au plus 49 traits à rejouer), refaire = rejouer un trait.
 */
export class EditorDocument {
  private readonly rasters: (Raster | null)[] = new Array<Raster | null>(MAX_LAYERS).fill(null);
  private readonly snapshots = new Map<number, Snapshot[]>();
  private applied: Stroke[] = [];
  private undone: Stroke[] = [];
  layers: LayerMeta[];

  constructor(
    readonly width: number,
    readonly height: number,
    layers: LayerMeta[] = defaultLayers(),
    private readonly context: RenderContext = {},
  ) {
    this.layers = layers.map((l) => ({ ...l }));
  }

  /**
   * Document rechargé depuis un brouillon : calques déjà rendus (par le Web Worker) et
   * points de reprise pour l'undo, sans rien rejouer sur le fil principal.
   */
  static restore(
    width: number,
    height: number,
    layers: LayerMeta[],
    strokes: Stroke[],
    rasters: ReadonlyMap<number, Uint8ClampedArray<ArrayBuffer>>,
    checkpoints: readonly {
      slot: number;
      slotCount: number;
      data: Uint8ClampedArray<ArrayBuffer>;
    }[],
  ): EditorDocument {
    const doc = new EditorDocument(width, height, layers);
    doc.applied = [...strokes];
    for (const [slot, data] of rasters) doc.rasters[slot] = { width, height, data };
    for (const checkpoint of checkpoints) {
      doc.snapshots.set(checkpoint.slot, [
        { slotCount: checkpoint.slotCount, raster: { width, height, data: checkpoint.data } },
      ]);
    }
    return doc;
  }

  get strokes(): readonly Stroke[] {
    return this.applied;
  }

  get canUndo(): boolean {
    return this.applied.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  layer(slot: number): LayerMeta | undefined {
    return this.layers.find((l) => l.slot === slot);
  }

  /** Calque d'un emplacement, créé à la première utilisation (économie de mémoire). */
  raster(slot: number): Raster {
    let raster = this.rasters[slot];
    if (raster === undefined || raster === null) {
      raster = createRaster(this.width, this.height);
      this.rasters[slot] = raster;
    }
    return raster;
  }

  private slotCount(slot: number): number {
    return this.applied.reduce((n, s) => (s.layer === slot ? n + 1 : n), 0);
  }

  /** Ajoute un trait (déjà quantifié) : rendu immédiat sur son calque. */
  addStroke(stroke: Stroke): Region {
    const meta = this.layer(stroke.layer);
    if (meta === undefined) throw new RangeError(`Calque ${String(stroke.layer)} inexistant.`);
    if (meta.locked) throw new RangeError(`Le calque « ${meta.name} » est verrouillé.`);
    if (this.applied.length >= STROKE_LIMITS.maxStrokes) {
      throw new RangeError('Nombre maximal de traits atteint pour ce mur.');
    }
    // Une nouvelle branche d'historique rend caducs les traits annulés et leurs instantanés.
    this.undone = [];
    const count = this.slotCount(stroke.layer);
    const kept = (this.snapshots.get(stroke.layer) ?? []).filter((s) => s.slotCount <= count);
    this.snapshots.set(stroke.layer, kept);

    renderStroke(this.raster(stroke.layer), stroke, this.context);
    this.applied.push(stroke);
    this.maybeSnapshot(stroke.layer, count + 1);
    return strokeRegion(stroke, this.width, this.height);
  }

  private maybeSnapshot(slot: number, slotCount: number): void {
    if (slotCount % SNAPSHOT_EVERY !== 0) return;
    const list = this.snapshots.get(slot) ?? [];
    if (list.some((s) => s.slotCount === slotCount)) return;
    list.push({ slotCount, raster: cloneRaster(this.raster(slot)) });
    // Les plus anciens instantanés sont libérés : un undo très lointain rejouera davantage.
    while (list.length > MAX_SNAPSHOTS_PER_SLOT) list.shift();
    this.snapshots.set(slot, list);
  }

  /** Reconstruit un calque avec ses `count` premiers traits. */
  private rebuild(slot: number, count: number): void {
    const snapshot = (this.snapshots.get(slot) ?? []).filter((s) => s.slotCount <= count).at(-1);
    const raster = this.raster(slot);
    if (snapshot === undefined) raster.data.fill(0);
    else raster.data.set(snapshot.raster.data);
    const slotStrokes = this.applied.filter((s) => s.layer === slot);
    for (let i = snapshot?.slotCount ?? 0; i < count; i++) {
      const stroke = slotStrokes[i];
      if (stroke !== undefined) renderStroke(raster, stroke, this.context);
    }
  }

  undo(): Region | null {
    const stroke = this.applied.pop();
    if (stroke === undefined) return null;
    this.undone.push(stroke);
    this.rebuild(stroke.layer, this.slotCount(stroke.layer));
    return { x: 0, y: 0, width: this.width, height: this.height };
  }

  redo(): Region | null {
    const stroke = this.undone.pop();
    if (stroke === undefined) return null;
    renderStroke(this.raster(stroke.layer), stroke, this.context);
    this.applied.push(stroke);
    this.maybeSnapshot(stroke.layer, this.slotCount(stroke.layer));
    return strokeRegion(stroke, this.width, this.height);
  }

  /** Nouveau calque au-dessus du calque actif (8 au plus, esquisse comprise). */
  addLayer(above?: number): LayerMeta | null {
    const used = new Set(this.layers.map((l) => l.slot));
    const slot = Array.from({ length: MAX_LAYERS }, (_, i) => i).find((i) => !used.has(i));
    if (slot === undefined) return null;
    const numbers = this.layers.filter((l) => !l.sketch).length + 1;
    const meta: LayerMeta = {
      slot,
      name: `Calque ${String(numbers)}`,
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal',
      sketch: false,
    };
    const index = above === undefined ? -1 : this.layers.findIndex((l) => l.slot === above);
    this.layers.splice(index < 0 ? this.layers.length : index + 1, 0, meta);
    return meta;
  }

  /**
   * Supprime un calque et tous ses traits (y compris ceux annulés) : l'historique des autres
   * calques est intact, mais cette suppression ne s'annule pas.
   */
  removeLayer(slot: number): void {
    if (this.layers.filter((l) => !l.sketch).length <= 1 && this.layer(slot)?.sketch === false) {
      throw new RangeError('Il faut garder au moins un calque.');
    }
    this.layers = this.layers.filter((l) => l.slot !== slot);
    this.applied = this.applied.filter((s) => s.layer !== slot);
    this.undone = this.undone.filter((s) => s.layer !== slot);
    this.snapshots.delete(slot);
    this.rasters[slot] = null;
  }

  /** Déplace un calque à la position `index` (0 = tout en bas). */
  moveLayer(slot: number, index: number): void {
    const from = this.layers.findIndex((l) => l.slot === slot);
    if (from < 0) return;
    const [meta] = this.layers.splice(from, 1);
    if (meta === undefined) return;
    this.layers.splice(Math.max(0, Math.min(this.layers.length, index)), 0, meta);
  }

  updateLayer(slot: number, patch: Partial<Omit<LayerMeta, 'slot' | 'sketch'>>): void {
    this.layers = this.layers.map((l) => (l.slot === slot ? { ...l, ...patch } : l));
  }

  /** Compose les calques visibles dans `target` (vidé dans la région au préalable). */
  composite(target: Raster, region?: Region, includeSketch = true): Raster {
    const x0 = region?.x ?? 0;
    const y0 = region?.y ?? 0;
    const w = region?.width ?? this.width;
    const h = region?.height ?? this.height;
    for (let y = y0; y < y0 + h; y++)
      target.data.fill(0, (y * this.width + x0) * 4, (y * this.width + x0 + w) * 4);
    const inputs = this.layers
      .filter((l) => includeSketch || !l.sketch)
      .flatMap((l) => {
        const raster = this.rasters[l.slot];
        return raster === undefined || raster === null
          ? []
          : [{ raster, opacity: l.opacity, blend: l.blend, visible: l.visible }];
      });
    return compositeLayers(target, inputs, region);
  }

  /** Image finale, sans le calque d'esquisse (ce qui sera publié). */
  flatten(): Raster {
    return this.composite(createRaster(this.width, this.height), undefined, false);
  }

  /** Couleur peinte visible à un point (pipette), ou null sur une zone vierge. */
  sampleColor(x: number, y: number, composite: Raster): [number, number, number] | null {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return null;
    const i = (py * this.width + px) * 4;
    if ((composite.data[i + 3] ?? 0) === 0) return null;
    return [composite.data[i] ?? 0, composite.data[i + 1] ?? 0, composite.data[i + 2] ?? 0];
  }
}
