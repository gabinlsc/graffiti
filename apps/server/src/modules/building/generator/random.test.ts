import { describe, expect, it } from 'vitest';
import { Rng } from './random.js';

const sample = (rng: Rng, n: number) => Array.from({ length: n }, () => rng.next());

describe('Rng', () => {
  it('produit la même suite pour la même graine', () => {
    expect(sample(new Rng('graine'), 50)).toEqual(sample(new Rng('graine'), 50));
  });

  it('produit des suites différentes pour des graines différentes', () => {
    expect(sample(new Rng('graine-a'), 10)).not.toEqual(sample(new Rng('graine-b'), 10));
  });

  it('reste dans [0, 1) et respecte les bornes', () => {
    const rng = new Rng('bornes');
    for (let i = 0; i < 2000; i++) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      const int = rng.int(-2, 3);
      expect(int).toBeGreaterThanOrEqual(-2);
      expect(int).toBeLessThanOrEqual(3);
      const real = rng.range(4, 5);
      expect(real).toBeGreaterThanOrEqual(4);
      expect(real).toBeLessThan(5);
    }
  });

  it('atteint toutes les valeurs entières, bornes comprises', () => {
    const rng = new Rng('couverture');
    const seen = new Set(Array.from({ length: 500 }, () => rng.int(1, 4)));
    expect([...seen].sort()).toEqual([1, 2, 3, 4]);
  });

  it('garde des sous-flux indépendants de l’ordre des tirages', () => {
    const a = new Rng('racine');
    a.next();
    a.next();
    const b = new Rng('racine');
    expect(sample(a.fork('etage/3'), 5)).toEqual(sample(b.fork('etage/3'), 5));
  });

  it('respecte les poids et refuse les listes vides', () => {
    const rng = new Rng('poids');
    const picks = Array.from({ length: 1000 }, () =>
      rng.weighted([
        ['rare', 1],
        ['courant', 9],
      ] as const),
    );
    const rare = picks.filter((p) => p === 'rare').length;
    expect(rare).toBeGreaterThan(50);
    expect(rare).toBeLessThan(160);
    expect(() => rng.pick([])).toThrow(RangeError);
    expect(() => rng.weighted([])).toThrow(RangeError);
  });
});
