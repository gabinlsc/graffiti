import { Worker } from 'node:worker_threads';
import { type RenderInput, type RenderOutput, renderGraff } from './render.js';

export interface GraffRenderer {
  render(input: RenderInput, timeoutMs: number): Promise<RenderOutput>;
}

export class RenderTimeoutError extends Error {
  constructor() {
    super('Le rendu a dépassé le temps imparti.');
    this.name = 'RenderTimeoutError';
  }
}

/** Rendu dans le processus (tests) : simple, mais bloque le fil pendant le rendu. */
export const inProcessRenderer: GraffRenderer = {
  render: (input) => Promise.resolve(renderGraff(input)),
};

/**
 * Chaque publication est rendue dans un `worker_thread`, arrêté net au-delà du délai.
 * En développement (tsx), le fil charge le TypeScript source ; en production, le fichier
 * compilé à côté du serveur.
 */
export class WorkerRenderer implements GraffRenderer {
  private readonly script: URL;

  constructor() {
    this.script = import.meta.url.endsWith('.ts')
      ? new URL('./render.worker.ts', import.meta.url)
      : new URL('./render-worker.js', import.meta.url);
  }

  render(input: RenderInput, timeoutMs: number): Promise<RenderOutput> {
    const worker = new Worker(this.script);
    return new Promise<RenderOutput>((resolve, reject) => {
      const timer = setTimeout(() => {
        void worker.terminate();
        reject(new RenderTimeoutError());
      }, timeoutMs);
      worker.once(
        'message',
        (message: { ok: true; output: RenderOutput } | { ok: false; message: string }) => {
          clearTimeout(timer);
          void worker.terminate();
          if (message.ok) resolve(message.output);
          else reject(new Error(message.message));
        },
      );
      worker.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      worker.postMessage(input);
    });
  }
}
