import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    seed: 'prisma/seed.ts',
    'set-role': 'src/cli/set-role.ts',
    'render-worker': 'src/modules/publish/render.worker.ts',
  },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // Les paquets du monorepo sont livrés en TypeScript source : on les intègre au bundle.
  noExternal: [/^@opengraffiti\//],
});
