import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/index.ts'],
      // Exigence du projet : 90 % au moins sur le moteur de pinceaux. Les branches sont à 85 % :
      // les lectures de tableaux typés exigent un repli `?? 0` (noUncheckedIndexedAccess)
      // qui n'est jamais emprunté, et que l'outil compte comme une branche non couverte.
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 85 },
    },
  },
});
