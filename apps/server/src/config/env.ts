import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  WEB_ORIGIN: z.url(),
  DATABASE_URL: z.url({
    protocol: /^(mysql|mariadb)$/,
    error: 'doit être une URL mysql:// ou mariadb://',
  }),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  /** Graine du bâtiment : même graine, même bâtiment. Ne jamais la changer après le premier seed. */
  BUILDING_SEED: z.string().trim().min(1).max(128).default('vertigo'),
  /** Préfixe public des fichiers servis par Nginx depuis le stockage. */
  MEDIA_BASE_URL: z
    .string()
    .min(1)
    .default('/media')
    .transform((value) => value.replace(/\/+$/, '')),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Valide les variables d'environnement.
 * Lève une erreur listant toutes les variables manquantes ou invalides :
 * le serveur refuse de démarrer plutôt que de tourner mal configuré.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')} : ${issue.message}`)
      .join('\n');
    throw new Error(`Configuration invalide :\n${issues}`);
  }
  return parsed.data;
}
