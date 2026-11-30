import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

// En local, la configuration vit dans le .env à la racine du monorepo.
// En production, les variables viennent de l'environnement du service systemd.
const rootEnvFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // `prisma generate` n'a pas besoin de base : l'URL n'est exigée que par les commandes de migration.
  ...(databaseUrl !== undefined && { datasource: { url: databaseUrl } }),
});
