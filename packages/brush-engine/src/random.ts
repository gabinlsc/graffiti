/**
 * Hasard déterministe d'un trait (mulberry32, opérations entières 32 bits).
 * Aucune fonction transcendante (log, cos…) : leurs derniers bits peuvent varier
 * d'un moteur JavaScript à l'autre, ce qui casserait l'identité des pixels.
 */
export class StrokeRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Réel dans [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /**
   * Approximation d'une loi normale centrée réduite par la somme de 4 uniformes
   * (Irwin-Hall), en arithmétique simple : variance 4/12, d'où la division par √(1/3).
   */
  gaussian(): number {
    const sum = this.next() + this.next() + this.next() + this.next();
    return (sum - 2) / 0.5773502691896257;
  }
}
