import type { AdminLock, LockGrant, WallStatusEvent } from '@opengraffiti/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Env } from '../../config/env.js';
import type { Database } from '../../db/prisma.js';
import { Prisma, type User, type WallLock } from '../../generated/prisma/client.js';
import { type Clock, DAY, HOUR, MINUTE, addMs } from '../../lib/clock.js';
import { randomToken } from '../../lib/crypto.js';
import { AppError } from '../../plugins/errors.js';
import { displayStatus } from '../building/building.service.js';
import type { LockNotifier } from './lock.notifier.js';

export interface LockConfig {
  leaseMs: number;
  holdMs: number;
  draftTtlMs: number;
  maxPerUser: number;
  /** null : un mur publié n'appartient qu'à son auteur. */
  overpaintAfterMs: number | null;
  expiringWarningMs: number;
}

export function lockConfigFromEnv(env: Env): LockConfig {
  return {
    leaseMs: env.LOCK_LEASE_SECONDS * 1000,
    holdMs: env.DRAFT_HOLD_MINUTES * MINUTE,
    draftTtlMs: env.DRAFT_TTL_HOURS * HOUR,
    maxPerUser: env.MAX_ACTIVE_LOCKS_PER_USER,
    overpaintAfterMs:
      env.ALLOW_OVERPAINT_AFTER_DAYS === null ? null : env.ALLOW_OVERPAINT_AFTER_DAYS * DAY,
    expiringWarningMs: 30_000,
  };
}

/** Isolation « lecture validée » : après avoir attendu un verrou de ligne, on lit l'état réel. */
const TX = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  timeout: 15_000,
  maxWait: 10_000,
};

const lockInvalid = () =>
  new AppError(
    409,
    'LOCK_INVALID',
    'Ta réservation de ce mur n’est plus valable. Recharge la page pour la reprendre.',
  );

function toGrant(wallCode: string, lock: WallLock, resumed: boolean): LockGrant {
  return {
    wallCode,
    token: lock.token,
    version: lock.version,
    state: lock.state,
    leaseExpiresAt: lock.leaseExpiresAt.toISOString(),
    resumed,
  };
}

export interface ReaperReport {
  /** false : une autre instance faisait déjà le ménage. */
  ran: boolean;
  idled: number;
  released: number;
  warned: number;
}

/**
 * Système de verrou des murs. Garanties (docs/LOCKING.md) :
 * - un seul verrou par mur, assuré par la clé primaire `wall_locks.wall_id` ;
 * - une acquisition = un INSERT, ou un UPDATE conditionnel sur un verrou mort ;
 * - toute opération d'édition exige le jeton secret du verrou ;
 * - la version (jeton de clôture) croît à chaque changement de détenteur ou d'onglet.
 * Toutes les heures viennent de l'horloge du serveur, jamais du client.
 */
export class LockService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly config: LockConfig,
    private readonly notifier: LockNotifier,
    private readonly log: FastifyBaseLogger,
  ) {}

  /**
   * Réserve un mur pour un onglet d'édition (`editSessionId`).
   * Si l'utilisateur le détient déjà (onglet fermé, réseau coupé), il le reprend ;
   * s'il est ouvert et actif dans un autre onglet, il faut passer par `takeover`.
   */
  async acquire(user: User, editSessionId: string, wallCode: string): Promise<LockGrant> {
    const now = this.clock();
    const outcome = await this.db.$transaction(async (tx) => {
      // Sérialise les demandes d'un même utilisateur : la limite de verrous tient en parallèle.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
      // Sérialise les demandes sur un même mur ; la clé primaire reste l'ultime garantie.
      const rows = await tx.$queryRaw<
        { id: number }[]
      >`SELECT id FROM walls WHERE code = ${wallCode} FOR UPDATE`;
      const wallId = rows[0]?.id;
      if (wallId === undefined)
        throw new AppError(404, 'NOT_FOUND', `Le mur ${wallCode} n’existe pas.`);

      const wall = await tx.wall.findUniqueOrThrow({
        where: { id: wallId },
        include: { currentVersion: { select: { authorId: true, createdAt: true } } },
      });
      const version = wall.currentVersion;
      if (version !== null && version.authorId !== user.id) {
        const limit = this.config.overpaintAfterMs;
        const canOverpaint = limit !== null && now.getTime() - version.createdAt.getTime() >= limit;
        if (!canOverpaint) {
          throw new AppError(
            403,
            'WALL_NOT_FREE',
            'Ce mur est déjà peint : seul son auteur peut le repeindre.',
          );
        }
      }

      const existing = await tx.wallLock.findUnique({
        where: { wallId },
        include: { user: { select: { pseudo: true } } },
      });
      const { lockCounter } = await tx.wall.update({
        where: { id: wallId },
        data: {
          lockCounter: { increment: 1 },
          ...(wall.status === 'FREE' && { status: 'LOCKED' }),
        },
        select: { lockCounter: true },
      });
      const fresh = {
        sessionId: editSessionId,
        token: randomToken(),
        state: 'EDITING' as const,
        version: lockCounter,
        leaseExpiresAt: addMs(now, this.config.leaseMs),
        holdExpiresAt: null,
        lastHeartbeat: now,
      };

      // Le mur est déjà à moi : reprise, sauf s'il est activement ouvert dans un autre onglet.
      if (existing !== null && existing.userId === user.id) {
        const activeElsewhere =
          existing.state === 'EDITING' &&
          existing.sessionId !== editSessionId &&
          existing.leaseExpiresAt > now;
        if (activeElsewhere) {
          throw new AppError(
            409,
            'LOCK_HELD_ELSEWHERE',
            'Ce mur est déjà ouvert dans un autre onglet ou appareil.',
          );
        }
        const lock = await tx.wallLock.update({ where: { wallId }, data: fresh });
        const previous = existing.sessionId === editSessionId ? null : existing.sessionId;
        return { lock, wallId, resumed: true, revokedSession: previous, previousOwnerId: null };
      }

      const held = await tx.wallLock.count({ where: { userId: user.id } });
      if (held >= this.config.maxPerUser) {
        throw new AppError(
          409,
          'LOCK_LIMIT',
          'Tu peins déjà un autre mur. Publie-le ou abandonne-le avant d’en réserver un nouveau.',
          {
            max: this.config.maxPerUser,
          },
        );
      }

      if (existing !== null) {
        // Verrou d'un autre : récupérable seulement s'il est mort (délai de garde écoulé).
        // La clause WHERE rend l'opération atomique : 0 ligne modifiée = refus.
        const holdEnd = addMs(now, -this.config.holdMs);
        const affected = await tx.$executeRaw`
          UPDATE wall_locks
          SET user_id = ${user.id}, session_id = ${fresh.sessionId}, token = ${fresh.token}, state = 'EDITING',
              acquired_at = ${now}, lease_expires_at = ${fresh.leaseExpiresAt}, hold_expires_at = NULL,
              last_heartbeat = ${now}, version = ${fresh.version}
          WHERE wall_id = ${wallId}
            AND ((state = 'IDLE' AND hold_expires_at < ${now})
              OR (state = 'EDITING' AND lease_expires_at < ${holdEnd}))`;
        if (affected === 0) throw wallLocked(existing.user.pseudo);
        await tx.draft.updateMany({
          where: { wallId, userId: existing.userId, status: 'ACTIVE' },
          data: { status: 'ABANDONED', expiresAt: addMs(now, this.config.draftTtlMs) },
        });
        const lock = await tx.wallLock.findUniqueOrThrow({ where: { wallId } });
        return {
          lock,
          wallId,
          resumed: false,
          revokedSession: existing.sessionId,
          previousOwnerId: existing.userId,
        };
      }

      try {
        const lock = await tx.wallLock.create({
          data: { wallId, userId: user.id, acquiredAt: now, ...fresh },
        });
        return { lock, wallId, resumed: false, revokedSession: null, previousOwnerId: null };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
          throw wallLocked(null);
        throw error;
      }
    }, TX);

    if (outcome.revokedSession !== null) {
      const reason = outcome.previousOwnerId === null ? 'takeover' : 'expired';
      this.notifier.lockRevoked(outcome.revokedSession, { wallCode, reason });
    }
    await this.broadcast([outcome.wallId]);
    this.log.info(
      { wallCode, userId: user.id, version: outcome.lock.version, resumed: outcome.resumed },
      'Verrou attribué',
    );
    return toGrant(wallCode, outcome.lock, outcome.resumed);
  }

  /**
   * Reprend son propre verrou depuis un autre onglet : nouveau jeton, nouvelle version.
   * L'ancien onglet est prévenu et toutes ses opérations seront refusées.
   */
  async takeover(user: User, editSessionId: string, wallCode: string): Promise<LockGrant> {
    const now = this.clock();
    const outcome = await this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: number }[]
      >`SELECT id FROM walls WHERE code = ${wallCode} FOR UPDATE`;
      const wallId = rows[0]?.id;
      if (wallId === undefined)
        throw new AppError(404, 'NOT_FOUND', `Le mur ${wallCode} n’existe pas.`);
      const existing = await tx.wallLock.findUnique({ where: { wallId } });
      if (existing?.userId !== user.id) {
        throw new AppError(409, 'LOCK_INVALID', 'Tu n’as pas de réservation en cours sur ce mur.');
      }
      const { lockCounter } = await tx.wall.update({
        where: { id: wallId },
        data: { lockCounter: { increment: 1 } },
        select: { lockCounter: true },
      });
      const lock = await tx.wallLock.update({
        where: { wallId },
        data: {
          sessionId: editSessionId,
          token: randomToken(),
          state: 'EDITING',
          version: lockCounter,
          leaseExpiresAt: addMs(now, this.config.leaseMs),
          holdExpiresAt: null,
          lastHeartbeat: now,
        },
      });
      return { lock, previousSession: existing.sessionId };
    }, TX);
    if (outcome.previousSession !== editSessionId) {
      this.notifier.lockRevoked(outcome.previousSession, { wallCode, reason: 'takeover' });
    }
    this.log.info(
      { wallCode, userId: user.id, version: outcome.lock.version },
      'Verrou repris dans un autre onglet',
    );
    return toGrant(wallCode, outcome.lock, true);
  }

  /**
   * Prolonge le bail. Une seule requête conditionnelle : jeton, utilisateur et mur doivent
   * correspondre, et le verrou ne doit pas avoir dépassé son délai de garde.
   * Un heartbeat sur un verrou en attente (réseau revenu) le remet en édition.
   */
  async heartbeat(
    user: User,
    wallCode: string,
    token: string,
  ): Promise<{ leaseExpiresAt: string }> {
    const now = this.clock();
    const leaseExpiresAt = addMs(now, this.config.leaseMs);
    const affected = await this.db.$executeRaw`
      UPDATE wall_locks l JOIN walls w ON w.id = l.wall_id
      SET l.lease_expires_at = ${leaseExpiresAt}, l.last_heartbeat = ${now}, l.state = 'EDITING', l.hold_expires_at = NULL
      WHERE w.code = ${wallCode} AND l.token = ${token} AND l.user_id = ${user.id}
        AND (l.state = 'EDITING' OR (l.state = 'IDLE' AND l.hold_expires_at > ${now}))`;
    if (affected === 0) throw lockInvalid();
    return { leaseExpiresAt: leaseExpiresAt.toISOString() };
  }

  /**
   * L'éditeur quitte la page (onglet fermé, navigation) : le verrou passe tout de suite en
   * attente, sans attendre la fin du bail. Le mur reste réservé pendant le délai de garde et
   * se reprend aussitôt depuis un nouvel onglet. Sans effet si le jeton n'est plus valable.
   */
  async pause(user: User, wallCode: string, token: string): Promise<void> {
    const now = this.clock();
    await this.db.$executeRaw`
      UPDATE wall_locks l JOIN walls w ON w.id = l.wall_id
      SET l.state = 'IDLE', l.hold_expires_at = ${addMs(now, this.config.holdMs)}, l.lease_expires_at = ${now}
      WHERE w.code = ${wallCode} AND l.token = ${token} AND l.user_id = ${user.id} AND l.state = 'EDITING'`;
  }

  /**
   * Vérifie qu'un jeton (et éventuellement une version) donne encore le droit d'éditer.
   * Utilisé par la sauvegarde des brouillons et la publication.
   */
  async verify(user: User, wallCode: string, token: string, version?: number): Promise<WallLock> {
    const lock = await this.db.wallLock.findFirst({
      where: { token, userId: user.id, wall: { code: wallCode } },
    });
    const now = this.clock();
    const alive =
      lock !== null &&
      (lock.state === 'EDITING' || (lock.holdExpiresAt !== null && lock.holdExpiresAt > now));
    if (!alive || (version !== undefined && lock.version !== version)) throw lockInvalid();
    return lock;
  }

  /** Abandon volontaire : le mur redevient libre, le brouillon reste lisible 24 h. */
  async release(user: User, wallCode: string, token: string): Promise<void> {
    const now = this.clock();
    const wallId = await this.db.$transaction(async (tx) => {
      const lock = await tx.wallLock.findFirst({
        where: { token, userId: user.id, wall: { code: wallCode } },
      });
      if (lock === null) throw lockInvalid();
      const { count } = await tx.wallLock.deleteMany({ where: { wallId: lock.wallId, token } });
      if (count !== 1) throw lockInvalid();
      await this.afterRemoval(tx, [lock], now);
      return lock.wallId;
    }, TX);
    this.log.info({ wallCode, userId: user.id }, 'Verrou abandonné');
    await this.broadcast([wallId]);
  }

  /** Libération forcée par un administrateur, raison obligatoire et journalisée. */
  async forceRelease(actor: User, wallCode: string, reason: string): Promise<void> {
    const now = this.clock();
    const removed = await this.db.$transaction(async (tx) => {
      const lock = await tx.wallLock.findFirst({ where: { wall: { code: wallCode } } });
      if (lock === null) throw new AppError(404, 'NOT_FOUND', 'Ce mur n’a pas de verrou actif.');
      await tx.wallLock.delete({ where: { wallId: lock.wallId } });
      await this.afterRemoval(tx, [lock], now);
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'lock.force_release',
          target: `wall:${wallCode}`,
          payload: { reason, holderId: lock.userId, version: lock.version },
          createdAt: now,
        },
      });
      return lock;
    }, TX);
    this.notifier.lockRevoked(removed.sessionId, { wallCode, reason: 'admin' });
    await this.broadcast([removed.wallId]);
  }

  /** Libère tous les verrous d'un utilisateur (bannissement). */
  async releaseAllForUser(userId: string, reason: 'banned'): Promise<number> {
    const now = this.clock();
    const locks = await this.db.$transaction(async (tx) => {
      const held = await tx.wallLock.findMany({
        where: { userId },
        include: { wall: { select: { code: true } } },
      });
      await tx.wallLock.deleteMany({ where: { userId } });
      await this.afterRemoval(tx, held, now);
      return held;
    }, TX);
    for (const lock of locks)
      this.notifier.lockRevoked(lock.sessionId, { wallCode: lock.wall.code, reason });
    await this.broadcast(locks.map((lock) => lock.wallId));
    return locks.length;
  }

  async listActive(): Promise<AdminLock[]> {
    const locks = await this.db.wallLock.findMany({
      orderBy: { acquiredAt: 'asc' },
      include: {
        user: { select: { id: true, pseudo: true } },
        wall: { select: { code: true, zone: { select: { floor: { select: { index: true } } } } } },
      },
    });
    return locks.map((lock) => ({
      wallCode: lock.wall.code,
      floorIndex: lock.wall.zone.floor.index,
      user: lock.user,
      state: lock.state,
      version: lock.version,
      acquiredAt: lock.acquiredAt.toISOString(),
      leaseExpiresAt: lock.leaseExpiresAt.toISOString(),
      holdExpiresAt: lock.holdExpiresAt?.toISOString() ?? null,
      lastHeartbeat: lock.lastHeartbeat.toISOString(),
    }));
  }

  /**
   * Ménage périodique, idempotent et exclusif entre instances (`GET_LOCK` MariaDB, porté par
   * la connexion de la transaction) :
   * 1. bail expiré → en attente (IDLE) pendant le délai de garde ;
   * 2. délai de garde écoulé → verrou supprimé, mur libéré, brouillon abandonné ;
   * 3. bail bientôt expiré sans heartbeat → avertissement à l'onglet.
   */
  async reap(): Promise<ReaperReport> {
    const now = this.clock();
    const result = await this.db.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<
          { got: bigint | number | null }[]
        >`SELECT GET_LOCK('lock_reaper', 0) AS got`;
        if (Number(row?.got) !== 1) return null;
        try {
          const expired = await tx.wallLock.findMany({
            where: { state: 'EDITING', leaseExpiresAt: { lt: now } },
            select: { wallId: true },
          });
          const idled = await tx.wallLock.updateMany({
            where: {
              wallId: { in: expired.map((l) => l.wallId) },
              state: 'EDITING',
              leaseExpiresAt: { lt: now },
            },
            data: { state: 'IDLE', holdExpiresAt: addMs(now, this.config.holdMs) },
          });

          const dead = await tx.wallLock.findMany({
            where: { state: 'IDLE', holdExpiresAt: { lt: now } },
            include: { wall: { select: { code: true } } },
          });
          if (dead.length > 0) {
            await tx.wallLock.deleteMany({
              where: {
                wallId: { in: dead.map((l) => l.wallId) },
                state: 'IDLE',
                holdExpiresAt: { lt: now },
              },
            });
            await this.afterRemoval(tx, dead, now);
          }

          const expiring = await tx.wallLock.findMany({
            where: {
              state: 'EDITING',
              leaseExpiresAt: { gte: now, lte: addMs(now, this.config.expiringWarningMs) },
            },
            include: { wall: { select: { code: true } } },
          });
          return { idled: idled.count, dead, expiring };
        } finally {
          await tx.$queryRaw`SELECT RELEASE_LOCK('lock_reaper')`;
        }
      },
      { ...TX, timeout: 60_000 },
    );

    if (result === null) return { ran: false, idled: 0, released: 0, warned: 0 };
    for (const lock of result.dead) {
      this.notifier.lockRevoked(lock.sessionId, { wallCode: lock.wall.code, reason: 'expired' });
    }
    for (const lock of result.expiring) {
      const secondsLeft = Math.max(
        0,
        Math.round((lock.leaseExpiresAt.getTime() - now.getTime()) / 1000),
      );
      this.notifier.lockExpiring(lock.sessionId, { wallCode: lock.wall.code, secondsLeft });
    }
    await this.broadcast(result.dead.map((lock) => lock.wallId));
    if (result.idled > 0 || result.dead.length > 0) {
      this.log.info({ idled: result.idled, released: result.dead.length }, 'Ménage des verrous');
    }
    return {
      ran: true,
      idled: result.idled,
      released: result.dead.length,
      warned: result.expiring.length,
    };
  }

  /** Après suppression de verrous : murs non publiés libérés, brouillons actifs abandonnés. */
  private async afterRemoval(
    tx: Prisma.TransactionClient,
    locks: readonly Pick<WallLock, 'wallId' | 'userId'>[],
    now: Date,
  ): Promise<void> {
    if (locks.length === 0) return;
    const wallIds = locks.map((lock) => lock.wallId);
    await tx.wall.updateMany({
      where: { id: { in: wallIds }, status: 'LOCKED' },
      data: { status: 'FREE' },
    });
    for (const lock of locks) {
      await tx.draft.updateMany({
        where: { wallId: lock.wallId, userId: lock.userId, status: 'ACTIVE' },
        data: { status: 'ABANDONED', expiresAt: addMs(now, this.config.draftTtlMs) },
      });
    }
  }

  /** Diffuse le statut d'affichage à jour des murs concernés. */
  private async broadcast(wallIds: readonly number[]): Promise<void> {
    if (wallIds.length === 0) return;
    try {
      const walls = await this.db.wall.findMany({
        where: { id: { in: [...wallIds] } },
        include: {
          lock: { select: { acquiredAt: true, user: { select: { pseudo: true } } } },
          zone: { select: { floor: { select: { index: true, buildingId: true } } } },
        },
      });
      for (const wall of walls) {
        const event: WallStatusEvent = {
          wallId: wall.id,
          wallCode: wall.code,
          floorIndex: wall.zone.floor.index,
          status: displayStatus(wall.status, wall.lock !== null),
          lockedBy: wall.lock === null ? null : { pseudo: wall.lock.user.pseudo },
          since: wall.lock?.acquiredAt.toISOString() ?? null,
        };
        this.notifier.wallStatus(wall.zone.floor.buildingId, event);
      }
    } catch (error) {
      // La diffusion est un confort : l'état en base fait foi et sera relu par les clients.
      this.log.warn({ err: error }, 'Diffusion du statut des murs impossible');
    }
  }
}

function wallLocked(pseudo: string | null): AppError {
  const message =
    pseudo === null
      ? 'Ce mur vient d’être réservé par quelqu’un d’autre.'
      : `Ce mur est en cours de peinture par ${pseudo}.`;
  return new AppError(409, 'WALL_LOCKED', message, pseudo === null ? {} : { lockedBy: pseudo });
}
