import { parentPort } from 'node:worker_threads';
import { type RenderInput, renderGraff } from './render.js';

/** Fil de rendu dédié : un rendu long ne bloque jamais le serveur (heartbeats, autres requêtes). */
parentPort?.on('message', (input: RenderInput) => {
  try {
    const output = renderGraff(input);
    parentPort?.postMessage({ ok: true, output }, [output.rgba.buffer]);
  } catch (error) {
    parentPort?.postMessage({
      ok: false,
      message: error instanceof Error ? error.message : 'Rendu impossible.',
    });
  }
});
