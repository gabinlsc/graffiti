import { type Stroke, quantizeStroke } from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { commonPrefix, compareWithServer } from './recovery';

const s = (seed: number): Stroke =>
  quantizeStroke({
    tool: 'marker',
    layer: 0,
    seed,
    color: [0, 0, 0],
    size: 2,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [{ x: 1, y: 1, p: 0.5, t: 0 }],
  });

describe('récupération des traits locaux', () => {
  it('mesure le début commun', () => {
    expect(commonPrefix([s(1), s(2)], [s(1), s(3)])).toBe(1);
    expect(commonPrefix([], [s(1)])).toBe(0);
  });

  it('ne propose rien quand le serveur a déjà tout', () => {
    expect(compareWithServer([s(1), s(2)], [s(1)])).toEqual({ kind: 'none' });
    expect(compareWithServer([s(1)], [s(1)])).toEqual({ kind: 'none' });
  });

  it('propose d’ajouter les traits manquants', () => {
    expect(compareWithServer([s(1)], [s(1), s(2)])).toEqual({ kind: 'append', extra: [s(2)] });
  });

  it('propose de remplacer une version divergente', () => {
    expect(compareWithServer([s(1), s(2)], [s(1), s(3), s(4)])).toEqual({
      kind: 'replace',
      strokes: [s(1), s(3), s(4)],
      prefix: 1,
    });
  });
});
