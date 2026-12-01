import { createRaster, hashRaster } from '@opengraffiti/brush-engine';
import { type Stroke, quantizeStroke } from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { EditorDocument, SNAPSHOT_EVERY, strokeRegion } from './document';

function stroke(seed: number, layer = 0, overrides: Partial<Stroke> = {}): Stroke {
  return quantizeStroke({
    tool: 'marker',
    layer,
    seed,
    color: [255, 43, 214],
    size: 6,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [
      { x: 10 + (seed % 40), y: 10 + (seed % 30), p: 0.5, t: 0 },
      { x: 60 - (seed % 20), y: 50, p: 0.5, t: 50 },
    ],
    ...overrides,
  });
}

const horizontal = [
  { x: 10, y: 50, p: 0.5, t: 0 },
  { x: 70, y: 50, p: 0.5, t: 50 },
];

const hashOf = (doc: EditorDocument) =>
  hashRaster(doc.composite(createRaster(doc.width, doc.height)));

describe('EditorDocument', () => {
  it('annule et rétablit à l’identique, au-delà des instantanés', () => {
    const doc = new EditorDocument(80, 64);
    const states: string[] = [hashOf(doc)];
    for (let i = 1; i <= SNAPSHOT_EVERY * 2 + 7; i++) {
      doc.addStroke(stroke(i));
      states.push(hashOf(doc));
    }
    for (let i = states.length - 1; i > 0; i--) {
      doc.undo();
      expect(hashOf(doc), `après annulation vers ${String(i - 1)}`).toBe(states[i - 1]);
    }
    expect(doc.canUndo).toBe(false);
    expect(doc.undo()).toBeNull();
    for (let i = 1; i < states.length; i++) doc.redo();
    expect(hashOf(doc)).toBe(states.at(-1));
    expect(doc.redo()).toBeNull();
  });

  it('abandonne les traits annulés quand on repeint', () => {
    const doc = new EditorDocument(80, 64);
    doc.addStroke(stroke(1));
    doc.addStroke(stroke(2));
    doc.undo();
    expect(doc.canRedo).toBe(true);
    doc.addStroke(stroke(3));
    expect(doc.canRedo).toBe(false);
    expect(doc.strokes.map((s) => s.seed)).toEqual([1, 3]);
  });

  it('garde des calques indépendants, réordonnables sans toucher aux traits', () => {
    const doc = new EditorDocument(80, 64);
    const top = doc.addLayer(0);
    expect(top?.slot).toBe(1);
    doc.addStroke(stroke(1, 0, { color: [255, 0, 0], points: horizontal }));
    doc.addStroke(stroke(1, 1, { color: [0, 0, 255], points: horizontal }));
    const composite = () => doc.composite(createRaster(80, 64));
    // Couleur dominante au milieu du trait (le marqueur laisse transparaître 3 % du dessous).
    const dominant = (r: ReturnType<typeof composite>) => {
      const i = (50 * 80 + 40) * 4;
      return (r.data[i] ?? 0) > (r.data[i + 2] ?? 0) ? 'rouge' : 'bleu';
    };
    expect(dominant(composite())).toBe('bleu');
    doc.moveLayer(1, 0);
    expect(dominant(composite())).toBe('rouge');
    expect(doc.strokes.map((s) => s.layer)).toEqual([0, 1]);
    doc.updateLayer(0, { visible: false });
    expect(dominant(composite())).toBe('bleu');
  });

  it('exclut le calque d’esquisse de l’image finale', () => {
    const doc = new EditorDocument(80, 64);
    doc.addStroke(stroke(1, 7));
    expect(hashRaster(doc.flatten())).toBe(hashRaster(createRaster(80, 64)));
    expect(hashOf(doc)).not.toBe(hashRaster(createRaster(80, 64)));
  });

  it('refuse de peindre sur un calque verrouillé ou inexistant', () => {
    const doc = new EditorDocument(80, 64);
    doc.updateLayer(0, { locked: true });
    expect(() => doc.addStroke(stroke(1))).toThrow(/verrouillé/);
    expect(() => doc.addStroke(stroke(1, 4))).toThrow(/inexistant/);
  });

  it('limite à 8 calques et garde au moins un calque de peinture', () => {
    const doc = new EditorDocument(80, 64);
    for (let i = 0; i < 6; i++) expect(doc.addLayer()).not.toBeNull();
    expect(doc.addLayer()).toBeNull();
    expect(doc.layers).toHaveLength(8);
    const fresh = new EditorDocument(10, 10);
    expect(() => {
      fresh.removeLayer(0);
    }).toThrow(/au moins un calque/);
  });

  it('supprime un calque avec ses traits', () => {
    const doc = new EditorDocument(80, 64);
    doc.addLayer();
    doc.addStroke(stroke(1, 0));
    doc.addStroke(stroke(2, 1));
    doc.undo();
    doc.removeLayer(1);
    expect(doc.canRedo).toBe(false);
    expect(doc.layers.map((l) => l.slot)).toEqual([0, 7]);
    expect(doc.strokes).toHaveLength(1);
  });

  it('prélève la couleur visible', () => {
    const doc = new EditorDocument(80, 64);
    doc.addStroke(stroke(1, 0, { color: [12, 34, 56], size: 20, points: horizontal }));
    const composite = doc.composite(createRaster(80, 64));
    expect(doc.sampleColor(40, 50, composite)).toEqual([12, 34, 56]);
    expect(doc.sampleColor(1, 1, composite)).toBeNull();
    expect(doc.sampleColor(-5, 1, composite)).toBeNull();
  });

  it('borne la zone à redessiner, coulures comprises', () => {
    const region = strokeRegion(stroke(1, 0, { tool: 'spray', size: 10 }), 500, 500);
    expect(region.x).toBeGreaterThanOrEqual(0);
    expect(region.height).toBeGreaterThan(100);
    expect(strokeRegion(stroke(1, 0, { tool: 'fill' }), 500, 400)).toEqual({
      x: 0,
      y: 0,
      width: 500,
      height: 400,
    });
  });
});
