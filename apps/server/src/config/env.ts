import { LOCK_DEFAULTS } from '@opengraffiti/shared';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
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
    SESSION_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .default('og_session'),
    /** Désactivable uniquement pour les tests automatisés. */
    RATE_LIMIT_ENABLED: z.stringbool().default(true),
    MAIL_TRANSPORT: z.enum(['console', 'smtp']).default('console'),
    /** smtp://utilisateur:motdepasse@hôte:587 ou smtps://… — requis si MAIL_TRANSPORT=smtp. */
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    MAIL_FROM: z.string().min(3).default('OpenGraffiti <no-reply@localhost>'),
    /** Verrou de mur (docs/LOCKING.md). */
    LOCK_LEASE_SECONDS: z.coerce
      .number()
      .int()
      .min(10)
      .max(3600)
      .default(LOCK_DEFAULTS.leaseSeconds),
    DRAFT_HOLD_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(1440)
      .default(LOCK_DEFAULTS.draftHoldMinutes),
    DRAFT_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(LOCK_DEFAULTS.draftTtlHours),
    MAX_ACTIVE_LOCKS_PER_USER: z.coerce
      .number()
      .int()
      .min(1)
      .max(50)
      .default(LOCK_DEFAULTS.maxActiveLocksPerUser),
    /** Vide ou absent : un mur publié n'appartient qu'à son auteur. Sinon, repris après N jours. */
    ALLOW_OVERPAINT_AFTER_DAYS: z
      .string()
      .optional()
      .transform((value) => (value === undefined || value.trim() === '' ? null : Number(value)))
      .pipe(z.number().int().min(1).max(3650).nullable()),
    LOCK_REAPER_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(300).default(15),
    /** Dossier des fichiers (traits, instantanés, images). En production : hors du code. */
    STORAGE_DIR: z.string().min(1).default('storage'),
    /** index.html du front compilé : active les aperçus de partage de /mur/:code (production). */
    WEB_INDEX_PATH: z.string().min(1).optional(),
  })
  .refine((env) => env.MAIL_TRANSPORT !== 'smtp' || env.SMTP_URL !== undefined, {
    path: ['SMTP_URL'],
    error: 'requis quand MAIL_TRANSPORT=smtp',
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
