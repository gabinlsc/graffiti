import { describe, expect, it } from 'vitest';
import { SlidingWindowLimiter } from './rate-limiter.js';

describe('SlidingWindowLimiter', () => {
  it('limite le nombre d’appels dans la fenêtre puis les réautorise', () => {
    let now = 0;
    const limiter = new SlidingWindowLimiter(() => now);
    expect(limiter.allow('a', 2, 1000)).toBe(true);
    expect(limiter.allow('a', 2, 1000)).toBe(true);
    expect(limiter.allow('a', 2, 1000)).toBe(false);
    expect(limiter.allow('b', 2, 1000)).toBe(true);
    now = 1000;
    expect(limiter.allow('a', 2, 1000)).toBe(true);
  });

  it('oublie les compteurs d’une connexion fermée', () => {
    const limiter = new SlidingWindowLimiter(() => 0);
    limiter.allow('s1:x', 1, 1000);
    limiter.forget('s1:');
    expect(limiter.allow('s1:x', 1, 1000)).toBe(true);
  });
});
