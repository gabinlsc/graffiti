import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // Exigence du projet : 90 % au moins sur le codec binaire des traits.
      include: ['src/stroke-codec.ts', 'src/strokes.ts'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 85 },
    },
  },
});
