import { createHash, randomBytes } from 'node:crypto';

/** Jeton secret : 32 octets aléatoires en base64url (43 caractères). */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Empreinte stockée en base à la place du jeton : une fuite de la base ne donne aucun accès. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Email masqué pour les logs : « j***@exemple.fr ». */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}
