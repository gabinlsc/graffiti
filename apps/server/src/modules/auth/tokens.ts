import type { Database } from '../../db/prisma.js';
import type { AuthTokenPurpose } from '../../generated/prisma/client.js';
import { addMs } from '../../lib/clock.js';
import { randomToken, sha256Hex } from '../../lib/crypto.js';

/**
 * Jetons à usage unique envoyés par email. Seule l'empreinte est stockée.
 * Émettre un nouveau jeton invalide les précédents de même usage pour cet utilisateur.
 */
export async function issueEmailToken(
  db: Database,
  userId: string,
  purpose: AuthTokenPurpose,
  ttlMs: number,
  now: Date,
): Promise<string> {
  const token = randomToken();
  await db.$transaction([
    db.authToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: now } }),
    db.authToken.create({
      data: { tokenHash: sha256Hex(token), userId, purpose, expiresAt: addMs(now, ttlMs) },
    }),
  ]);
  return token;
}

/** Utilisateur porteur d'un jeton encore valide, sans le consommer. */
export async function peekEmailToken(
  db: Database,
  token: string,
  purpose: AuthTokenPurpose,
  now: Date,
): Promise<string | null> {
  const row = await db.authToken.findFirst({
    where: { tokenHash: sha256Hex(token), purpose, usedAt: null, expiresAt: { gt: now } },
    select: { userId: true },
  });
  return row?.userId ?? null;
}

/**
 * Consomme un jeton de façon atomique : la mise à jour conditionnelle garantit qu'un même
 * lien ne sert qu'une fois, même cliqué deux fois en parallèle.
 */
export async function consumeEmailToken(
  db: Pick<Database, 'authToken'>,
  token: string,
  purpose: AuthTokenPurpose,
  now: Date,
): Promise<string | null> {
  const tokenHash = sha256Hex(token);
  const { count } = await db.authToken.updateMany({
    where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (count !== 1) return null;
  const row = await db.authToken.findUnique({ where: { tokenHash }, select: { userId: true } });
  return row?.userId ?? null;
}
