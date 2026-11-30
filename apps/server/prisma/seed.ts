import { loadEnv } from '../src/config/env.js';
import { createDatabase } from '../src/db/prisma.js';
import { seedBuilding } from '../src/modules/building/building.seed.js';

/**
 * Génère le bâtiment en base depuis BUILDING_SEED.
 * Utilisé par `prisma db seed` en développement et par `node dist/seed.js` en production.
 */
async function main(): Promise<void> {
  const env = loadEnv();
  const db = createDatabase(env);
  try {
    const report = await seedBuilding(db, env.BUILDING_SEED);
    const lines = [
      `Bâtiment ${String(report.buildingId)} (graine « ${env.BUILDING_SEED} ») :`,
      `  ${String(report.created)} murs créés, ${String(report.updated)} mis à jour, ${String(report.unchanged)} inchangés`,
    ];
    if (report.preserved.length > 0) {
      lines.push(
        `  ${String(report.preserved.length)} murs peints conservés malgré une géométrie différente`,
      );
    }
    if (report.orphaned.length > 0) {
      lines.push(
        `  ${String(report.orphaned.length)} murs orphelins conservés (plus produits par le générateur)`,
      );
    }
    process.stdout.write(`${lines.join('\n')}\n`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
