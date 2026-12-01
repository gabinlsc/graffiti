import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDatabase, pingDatabase } from './db/prisma.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const db = createDatabase(env);
  // Échec immédiat si la base est injoignable au démarrage : mieux vaut un redémarrage
  // systemd qu'un serveur qui accepte des requêtes qu'il ne peut pas servir.
  if (!(await pingDatabase(db, 10_000))) {
    await db.$disconnect();
    throw new Error('Base de données injoignable : vérifie DATABASE_URL et que MariaDB tourne.');
  }
  const app = await buildApp({ env, db, startJobs: true });

  // Arrêt propre : on laisse les requêtes en cours se terminer, puis on ferme la base.
  const shutdown = (signal: NodeJS.Signals): void => {
    app.log.info({ signal }, 'Arrêt du serveur');
    app
      .close()
      .then(() => db.$disconnect())
      .then(
        () => process.exit(0),
        (error: unknown) => {
          app.log.error({ err: error }, "Échec de l'arrêt propre");
          process.exit(1);
        },
      );
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  await app.listen({ host: env.HOST, port: env.PORT });
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
