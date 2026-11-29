import { defineConfig } from 'vitest/config';

// Tests d'intégration : vraie base MariaDB (voir docker-compose.test.yml).
// Exécutés en série car ils partagent la même base et la vident entre chaque test.
export default defineConfig({
  test: {
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['src/test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
