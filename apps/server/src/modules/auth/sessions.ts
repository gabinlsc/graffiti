import type { Database } from '../../db/prisma.js';
import type { User } from '../../generated/prisma/client.js';
import { type Clock, DAY, HOUR, addMs } from '../../lib/clock.js';
import { randomToken, sha256Hex } from '../../lib/crypto.js';

export const SESSION_TTL_MS = 30 * DAY;
/** On ne prolonge la session qu'au plus une fois par heure, pour éviter une écriture par requête. */
const SLIDE_EVERY_MS = HOUR;

export interface ResolvedSession {
  sessionId: string;
  user: User;
}

/**
 * Sessions serveur. Le cookie porte un jeton aléatoire ; la base n'en garde que l'empreinte
 * SHA-256, qui sert d'identifiant de session.
 */
export class SessionService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  async create(
    userId: string,
    userAgent: string | undefined,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomToken();
    const now = this.clock();
    const expiresAt = addMs(now, SESSION_TTL_MS);
    await this.db.session.create({
      data: {
        id: sha256Hex(token),
        userId,
        expiresAt,
        lastSeenAt: now,
        createdAt: now,
        userAgent: userAgent?.slice(0, 255) ?? null,
      },
    });
    return { token, expiresAt };
  }

  /** Session valide pour ce jeton (expiration glissante), ou null. Une session expirée est supprimée. */
  async resolve(token: string): Promise<ResolvedSession | null> {
    const id = sha256Hex(token);
    const session = await this.db.session.findUnique({ where: { id }, include: { user: true } });
    if (session === null) return null;

    const now = this.clock();
    if (session.expiresAt <= now) {
      await this.db.session.deleteMany({ where: { id } });
      return null;
    }
    if (now.getTime() - session.lastSeenAt.getTime() >= SLIDE_EVERY_MS) {
      await this.db.session.update({
        where: { id },
        data: { lastSeenAt: now, expiresAt: addMs(now, SESSION_TTL_MS) },
      });
    }
    return { sessionId: id, user: session.user };
  }

  async destroy(sessionId: string): Promise<void> {
    await this.db.session.deleteMany({ where: { id: sessionId } });
  }

  async destroyAllForUser(userId: string): Promise<void> {
    await this.db.session.deleteMany({ where: { userId } });
  }
}
