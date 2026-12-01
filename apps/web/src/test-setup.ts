import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom n'implémente pas ResizeObserver (présent dans tous les navigateurs ciblés).
class ResizeObserverStub {
  observe(): void {
    // Rien à observer dans jsdom : aucune mise en page réelle.
  }

  unobserve(): void {
    // Idem.
  }

  disconnect(): void {
    // Idem.
  }
}
if (!('ResizeObserver' in globalThis)) globalThis.ResizeObserver = ResizeObserverStub;
