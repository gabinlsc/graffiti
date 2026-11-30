import { z } from 'zod';

/** Règles de compte partagées : le front valide avant envoi, le serveur revalide toujours. */
export const PSEUDO_MIN = 3;
export const PSEUDO_MAX = 20;
export const PASSWORD_MIN = 10;
/** Au-delà, argon2 coûterait inutilement cher : on borne pour éviter les abus. */
export const PASSWORD_MAX = 128;

/** Pseudos interdits (comparés en minuscules) : rôles, marque, termes système. */
export const RESERVED_PSEUDOS: readonly string[] = [
  'admin',
  'administrateur',
  'administrator',
  'root',
  'system',
  'systeme',
  'moderateur',
  'moderator',
  'modo',
  'staff',
  'support',
  'contact',
  'aide',
  'help',
  'opengraffiti',
  'open-graffiti',
  'open_graffiti',
  'officiel',
  'official',
  'anonyme',
  'anonymous',
  'graffeur-anonyme',
  'graffeur_anonyme',
  'api',
  'www',
  'mail',
  'null',
  'undefined',
  'me',
  'moi',
];

export const pseudoSchema = z
  .string()
  .trim()
  .min(PSEUDO_MIN, `Le pseudo doit faire au moins ${PSEUDO_MIN} caractères.`)
  .max(PSEUDO_MAX, `Le pseudo doit faire au plus ${PSEUDO_MAX} caractères.`)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Lettres sans accent, chiffres, « _ » et « - » uniquement.')
  .refine((value) => !RESERVED_PSEUDOS.includes(value.toLowerCase()), 'Ce pseudo est réservé.');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Adresse email trop longue.')
  .pipe(z.email('Adresse email invalide.'));

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Le mot de passe doit faire au moins ${PASSWORD_MIN} caractères.`)
  .max(PASSWORD_MAX, `Le mot de passe doit faire au plus ${PASSWORD_MAX} caractères.`);

/** Jeton reçu par email : 32 octets en base64url. */
export const emailTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Lien invalide.');

export const registerBodySchema = z.object({
  pseudo: pseudoSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterBody = z.infer<typeof registerBodySchema>;

export const loginBodySchema = z.object({
  /** Pseudo ou adresse email. */
  login: z.string().trim().min(1, 'Indique ton pseudo ou ton email.').max(254),
  password: z.string().min(1, 'Indique ton mot de passe.').max(PASSWORD_MAX),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const verifyEmailBodySchema = z.object({ token: emailTokenSchema });
export const forgotPasswordBodySchema = z.object({ email: emailSchema });
export const resetPasswordBodySchema = z.object({
  token: emailTokenSchema,
  password: passwordSchema,
});

export const ROLES = ['USER', 'MODERATOR', 'ADMIN'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const meUserSchema = z.object({
  id: z.string(),
  pseudo: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  role: roleSchema,
  createdAt: z.iso.datetime(),
});
export type MeUser = z.infer<typeof meUserSchema>;

/** `GET /me` : `user` vaut null pour un visiteur non connecté. */
export const meResponseSchema = z.object({ user: meUserSchema.nullable() });
export type MeResponse = z.infer<typeof meResponseSchema>;

export const authResponseSchema = z.object({ user: meUserSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;
