/**
 * Générateur pseudo-aléatoire déterministe.
 * Même graine → même suite de nombres, sur toute plateforme : on n'utilise que des
 * opérations entières 32 bits (Math.imul), jamais Math.random.
 */

/** Hache une chaîne en entier 32 bits non signé (variante de MurmurHash3, mélange final fmix32). */
function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export class Rng {
  private state: number;

  constructor(private readonly seed: string) {
    this.state = hashString(seed);
  }

  /** Nombre dans [0, 1) — algorithme mulberry32. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Réel dans [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Entier dans [min, max], bornes incluses. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.next() * items.length)];
    if (item === undefined) {
      throw new RangeError('Impossible de choisir dans une liste vide.');
    }
    return item;
  }

  /** Choix pondéré : [[valeur, poids], …]. */
  weighted<T>(entries: readonly (readonly [T, number])[]): T {
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = this.next() * total;
    for (const [value, weight] of entries) {
      roll -= weight;
      if (roll < 0) return value;
    }
    const last = entries.at(-1);
    if (last === undefined) {
      throw new RangeError('Impossible de choisir dans une liste vide.');
    }
    return last[0];
  }

  /**
   * Sous-générateur indépendant. Chaque étage tire de son propre flux :
   * modifier la génération d'un étage ne décale pas celle des autres.
   */
  fork(label: string): Rng {
    return new Rng(`${this.seed}/${label}`);
  }
}
