import { hash, verify } from '@node-rs/argon2';

/**
 * Paramètres recommandés par l'OWASP (19 Mio, 2 passes). L'algorithme par défaut de la
 * bibliothèque est argon2id (vérifié par test sur le préfixe de l'empreinte).
 */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

/** Empreinte factice : vérifiée quand le compte n'existe pas, pour un temps de réponse identique. */
const DUMMY_HASH = hash('compte-inexistant-temps-constant', OPTIONS);

export async function verifyPassword(
  passwordHash: string | null,
  password: string,
): Promise<boolean> {
  try {
    const ok = await verify(passwordHash ?? (await DUMMY_HASH), password);
    return passwordHash !== null && ok;
  } catch {
    return false;
  }
}
