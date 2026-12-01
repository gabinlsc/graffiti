import {
  AUTO_HIDE_THRESHOLD,
  type AuditLogPage,
  type BanBody,
  type ModeratedUser,
  type ModerationItem,
  PERMANENT_BAN_UNTIL,
  type ReportBody,
  type ReportReason,
  type Role,
  type WallModeratedEvent,
} from '@opengraffiti/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../../db/prisma.js';
import { Prisma, type User } from '../../generated/prisma/client.js';
import { type Clock, DAY } from '../../lib/clock.js';
import { AppError } from '../../plugins/errors.js';

export interface ModerationNotifier {
  wallModerated(buildingId: number, event: WallModeratedEvent): void;
}

/** Seule partie du service des verrous dont la modération a besoin. */
export interface LockReleaser {
  releaseAllForUser(userId: string, reason: 'banned'): Promise<number>;
}

const TX = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  timeout: 15_000,
  maxWait: 10_000,
};

const ROLE_RANK: Record<Role, number> = { USER: 0, MODERATOR: 1, ADMIN: 2 };

const QUEUE_SIZE = 100;
const AUDIT_PAGE = 50;

const graffNotFound = () =>
  new AppError(404, 'NOT_FOUND', 'Ce graff n’existe pas ou n’est plus visible.');
const userNotFound = () => new AppError(404, 'NOT_FOUND', 'Aucun compte avec ce pseudo.');

export class ModerationService {
  constructor(
    private readonly db: Database,
    private readonly locks: LockReleaser,
    private readonly notifier: ModerationNotifier,
    private readonly clock: Clock,
    private readonly mediaBaseUrl: string,
    private readonly log: FastifyBaseLogger,
  ) {}

  /**
   * Signalement par une personne vérifiée. La ligne du graff est verrouillée pour que le
   * comptage des signalements ouverts et le masquage automatique restent cohérents quand
   * plusieurs signalements arrivent en même temps.
   */
  async report(user: User, versionId: string, body: ReportBody): Promise<void> {
    const now = this.clock();
    const hidden = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM graff_versions WHERE id = ${versionId} FOR UPDATE`;
      const version = await tx.graffVersion.findUnique({
        where: { id: versionId },
        select: { authorId: true, hidden: true },
      });
      if (version === null) throw graffNotFound();
      if (version.authorId === user.id) {
        throw new AppError(400, 'OWN_GRAFF', 'Tu ne peux pas signaler ton propre graff.');
      }
      const comment = body.comment === undefined || body.comment === '' ? null : body.comment;
      await tx.report.createMany({
        data: [{ versionId, reporterId: user.id, reason: body.reason, comment, createdAt: now }],
        skipDuplicates: true,
      });
      if (version.hidden) return false;
      const open = await tx.report.count({ where: { versionId, status: 'OPEN' } });
      if (open < AUTO_HIDE_THRESHOLD) return false;
      await tx.graffVersion.update({ where: { id: versionId }, data: { hidden: true } });
      await tx.auditLog.create({
        data: {
          actorId: null,
          action: 'graff.auto_hide',
          target: `graff:${versionId}`,
          payload: { openReports: open },
          createdAt: now,
        },
      });
      return true;
    }, TX);
    if (hidden) {
      this.log.info({ versionId }, 'Graff masqué automatiquement après signalements');
      await this.notify(versionId, true);
    }
  }

  /** File de modération : graffs ayant des signalements ouverts, les masqués d'abord. */
  async queue(): Promise<ModerationItem[]> {
    const open = await this.db.report.findMany({
      where: { status: 'OPEN' },
      orderBy: { createdAt: 'asc' },
      select: { versionId: true, reason: true, comment: true, createdAt: true },
    });
    const grouped = new Map<string, typeof open>();
    for (const report of open) {
      const list = grouped.get(report.versionId) ?? [];
      list.push(report);
      grouped.set(report.versionId, list);
    }
    const versions = await this.db.graffVersion.findMany({
      where: { id: { in: [...grouped.keys()] } },
      include: {
        author: { select: { pseudo: true } },
        wall: { select: { code: true, zone: { select: { floor: { select: { index: true } } } } } },
      },
    });
    const items = versions.map((version): ModerationItem => {
      const reports = grouped.get(version.id) ?? [];
      const reasons: Partial<Record<ReportReason, number>> = {};
      for (const report of reports) reasons[report.reason] = (reasons[report.reason] ?? 0) + 1;
      return {
        versionId: version.id,
        wallCode: version.wall.code,
        floorIndex: version.wall.zone.floor.index,
        title: version.title,
        author: { pseudo: version.author.pseudo },
        publishedAt: version.createdAt.toISOString(),
        hidden: version.hidden,
        thumb: `${this.mediaBaseUrl}/${version.thumbKey}`,
        medium: `${this.mediaBaseUrl}/${version.mediumKey}`,
        reportCount: reports.length,
        reasons,
        comments: reports.flatMap((report) => (report.comment === null ? [] : [report.comment])),
        firstReportedAt: (reports[0]?.createdAt ?? version.createdAt).toISOString(),
      };
    });
    items.sort(
      (a, b) =>
        Number(b.hidden) - Number(a.hidden) ||
        b.reportCount - a.reportCount ||
        a.firstReportedAt.localeCompare(b.firstReportedAt),
    );
    return items.slice(0, QUEUE_SIZE);
  }

  /** Décision d'un modérateur, avec ou sans signalement préalable ; toujours journalisée. */
  async decide(
    actor: User,
    versionId: string,
    action: 'hide' | 'restore',
    note: string,
  ): Promise<void> {
    const now = this.clock();
    const hidden = action === 'hide';
    const changed = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM graff_versions WHERE id = ${versionId} FOR UPDATE`;
      const version = await tx.graffVersion.findUnique({
        where: { id: versionId },
        select: { hidden: true, author: { select: { pseudo: true } } },
      });
      if (version === null) throw graffNotFound();
      await tx.graffVersion.update({ where: { id: versionId }, data: { hidden } });
      const { count } = await tx.report.updateMany({
        where: { versionId, status: 'OPEN' },
        data: { status: hidden ? 'ACTIONED' : 'DISMISSED' },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: hidden ? 'graff.hide' : 'graff.restore',
          target: `graff:${versionId}`,
          payload: { note, closedReports: count, author: version.author.pseudo },
          createdAt: now,
        },
      });
      return version.hidden !== hidden;
    }, TX);
    if (changed) await this.notify(versionId, hidden);
  }

  /**
   * Suspension d'un compte : sessions fermées, puis verrous libérés (le compte ne peut plus en
   * reprendre). Un modérateur ne peut suspendre qu'un rôle inférieur au sien.
   */
  async ban(actor: User, pseudo: string, body: BanBody): Promise<void> {
    const target = await this.target(actor, pseudo);
    const now = this.clock();
    const until =
      body.days === null
        ? new Date(PERMANENT_BAN_UNTIL)
        : new Date(now.getTime() + body.days * DAY);
    await this.db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: { bannedUntil: until, banReason: body.reason },
      });
      await tx.session.deleteMany({ where: { userId: target.id } });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'user.ban',
          target: `user:${target.pseudoLower}`,
          payload: { reason: body.reason, days: body.days, until: until.toISOString() },
          createdAt: now,
        },
      });
    }, TX);
    const released = await this.locks.releaseAllForUser(target.id, 'banned');
    this.log.info({ userId: target.id, released }, 'Compte suspendu');
  }

  async unban(actor: User, pseudo: string, note: string): Promise<void> {
    const target = await this.target(actor, pseudo);
    await this.db.$transaction([
      this.db.user.update({
        where: { id: target.id },
        data: { bannedUntil: null, banReason: null },
      }),
      this.db.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'user.unban',
          target: `user:${target.pseudoLower}`,
          payload: { note },
          createdAt: this.clock(),
        },
      }),
    ]);
  }

  /** Changement de rôle, réservé aux administrateurs (vérifié par la route). */
  async setRole(actor: User, pseudo: string, role: Role, note: string): Promise<void> {
    const target = await this.db.user.findUnique({ where: { pseudoLower: pseudo.toLowerCase() } });
    if (target === null) throw userNotFound();
    if (target.id === actor.id) {
      throw new AppError(400, 'SELF_ACTION', 'Tu ne peux pas changer ton propre rôle.');
    }
    await this.db.$transaction([
      this.db.user.update({ where: { id: target.id }, data: { role } }),
      this.db.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'user.role.set',
          target: `user:${target.pseudoLower}`,
          payload: { from: target.role, to: role, note },
          createdAt: this.clock(),
        },
      }),
    ]);
  }

  /**
   * Recherche par début de pseudo. Sans recherche : les comptes suspendus et l'équipe de
   * modération, pour garder un œil sur les décisions en cours.
   */
  async users(query: string): Promise<ModeratedUser[]> {
    const where: Prisma.UserWhereInput =
      query === ''
        ? { OR: [{ bannedUntil: { gt: this.clock() } }, { role: { not: 'USER' } }] }
        : { pseudoLower: { startsWith: query.toLowerCase() } };
    const users = await this.db.user.findMany({
      where,
      orderBy: { pseudoLower: 'asc' },
      take: query === '' ? 50 : 20,
    });
    const ids = users.map((user) => user.id);
    const counts = await this.db.graffVersion.groupBy({
      by: ['authorId', 'hidden'],
      where: { authorId: { in: ids } },
      _count: { _all: true },
    });
    const count = (id: string, hidden: boolean) =>
      counts.find((row) => row.authorId === id && row.hidden === hidden)?._count._all ?? 0;
    return users.map((user) => ({
      pseudo: user.pseudo,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
      bannedUntil: user.bannedUntil?.toISOString() ?? null,
      banReason: user.banReason,
      publishedCount: count(user.id, false) + count(user.id, true),
      hiddenCount: count(user.id, true),
    }));
  }

  /** Journal d'audit, du plus récent au plus ancien, par pages. */
  async audit(before: string | undefined, action: string | undefined): Promise<AuditLogPage> {
    const rows = await this.db.auditLog.findMany({
      where: action === undefined ? {} : { action: { startsWith: action } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: AUDIT_PAGE + 1,
      ...(before === undefined ? {} : { cursor: { id: before }, skip: 1 }),
    });
    const page = rows.slice(0, AUDIT_PAGE);
    const actorIds = [
      ...new Set(page.flatMap((row) => (row.actorId === null ? [] : [row.actorId]))),
    ];
    const actors = await this.db.user.findMany({
      where: { id: { in: actorIds } },
      select: { id: true, pseudo: true },
    });
    const pseudoOf = new Map(actors.map((actor) => [actor.id, actor.pseudo]));
    return {
      entries: page.map((row) => {
        const pseudo = row.actorId === null ? undefined : pseudoOf.get(row.actorId);
        const payload = row.payload;
        return {
          id: row.id,
          actor: row.actorId === null ? null : { pseudo: pseudo ?? 'compte supprimé' },
          action: row.action,
          target: row.target,
          payload:
            typeof payload === 'object' && payload !== null && !Array.isArray(payload)
              ? payload
              : { value: payload },
          createdAt: row.createdAt.toISOString(),
        };
      }),
      next: rows.length > AUDIT_PAGE ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /** Compte visé par une sanction : jamais soi-même, jamais un rôle égal ou supérieur. */
  private async target(actor: User, pseudo: string): Promise<User> {
    const target = await this.db.user.findUnique({ where: { pseudoLower: pseudo.toLowerCase() } });
    if (target === null) throw userNotFound();
    if (target.id === actor.id) {
      throw new AppError(400, 'SELF_ACTION', 'Tu ne peux pas te sanctionner toi-même.');
    }
    if (ROLE_RANK[target.role] >= ROLE_RANK[actor.role]) {
      throw new AppError(403, 'FORBIDDEN', 'Ce compte a un rôle égal ou supérieur au tien.');
    }
    return target;
  }

  private async notify(versionId: string, hidden: boolean): Promise<void> {
    const version = await this.db.graffVersion.findUnique({
      where: { id: versionId },
      select: {
        wall: {
          select: {
            id: true,
            code: true,
            zone: { select: { floor: { select: { index: true, buildingId: true } } } },
          },
        },
      },
    });
    if (version === null) return;
    const { wall } = version;
    this.notifier.wallModerated(wall.zone.floor.buildingId, {
      wallId: wall.id,
      wallCode: wall.code,
      floorIndex: wall.zone.floor.index,
      versionId,
      hidden,
    });
  }
}
