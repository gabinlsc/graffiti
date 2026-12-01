import {
  type GraffCard,
  type GraffDetail,
  type LikeResponse,
  type Profile,
  layersSchema,
} from '@opengraffiti/shared';
import type { Database } from '../../db/prisma.js';
import type { Prisma, User } from '../../generated/prisma/client.js';
import { type Clock, DAY } from '../../lib/clock.js';
import { AppError } from '../../plugins/errors.js';
import type { StorageDriver } from '../../storage/storage.js';
import { toVersionDto } from '../publish/publish.service.js';

const CARD_INCLUDE = {
  author: { select: { pseudo: true } },
  wall: { select: { code: true, zone: { select: { floor: { select: { index: true } } } } } },
} satisfies Prisma.GraffVersionInclude;

type CardVersion = Prisma.GraffVersionGetPayload<{ include: typeof CARD_INCLUDE }>;

/** Graff visible : version courante de son mur, non masquée par la modération. */
const VISIBLE: Prisma.GraffVersionWhereInput = { hidden: false, currentOf: { isNot: null } };

const notFound = () =>
  new AppError(404, 'NOT_FOUND', 'Ce graff n’existe pas ou n’est plus visible.');

export class SocialService {
  constructor(
    private readonly db: Database,
    private readonly storage: StorageDriver,
    private readonly clock: Clock,
    private readonly mediaBaseUrl: string,
  ) {}

  private card(v: CardVersion): GraffCard {
    return {
      id: v.id,
      wallCode: v.wall.code,
      floorIndex: v.wall.zone.floor.index,
      title: v.title,
      author: { pseudo: v.author.pseudo },
      likeCount: v.likeCount,
      publishedAt: v.createdAt.toISOString(),
      thumb: `${this.mediaBaseUrl}/${v.thumbKey}`,
      medium: `${this.mediaBaseUrl}/${v.mediumKey}`,
    };
  }

  async detail(id: string, viewer: User | null): Promise<GraffDetail> {
    const version = await this.db.graffVersion.findUnique({
      where: { id },
      include: {
        ...CARD_INCLUDE,
        wall: {
          select: {
            code: true,
            canvasW: true,
            canvasH: true,
            currentVersionId: true,
            zone: { select: { floor: { select: { index: true } } } },
          },
        },
      },
    });
    // Un graff masqué n'est plus consultable que par l'équipe de modération.
    const staff = viewer !== null && viewer.role !== 'USER';
    if (version === null || (version.hidden && !staff)) throw notFound();
    const liked =
      viewer === null
        ? null
        : await this.db.like.findUnique({
            where: { userId_versionId: { userId: viewer.id, versionId: id } },
          });
    const layers = layersSchema.safeParse(version.layers);
    return {
      ...toVersionDto(version, version.wall.code, version.wall.currentVersionId, this.mediaBaseUrl),
      floorIndex: version.wall.zone.floor.index,
      canvasW: version.wall.canvasW,
      canvasH: version.wall.canvasH,
      likedByMe: liked !== null,
      layers: layers.success ? layers.data : null,
    };
  }

  /** J'aime : un seul par personne et par graff, compteur mis à jour dans la même transaction. */
  async like(user: User, versionId: string): Promise<LikeResponse> {
    const version = await this.db.graffVersion.findUnique({
      where: { id: versionId },
      select: { hidden: true },
    });
    if (version === null || version.hidden) throw notFound();
    // INSERT IGNORE : un double clic ou deux onglets ne créent jamais deux j'aime, sans
    // erreur ni interblocage ; le compteur n'augmente que si la ligne a vraiment été créée.
    const likeCount = await this.db.$transaction(async (tx) => {
      // Verrou exclusif d'abord : la clé étrangère de `likes` poserait sinon un verrou partagé
      // sur le graff, et deux j'aime simultanés s'interbloqueraient au moment du compteur.
      await tx.$queryRaw`SELECT id FROM graff_versions WHERE id = ${versionId} FOR UPDATE`;
      const inserted = await tx.$executeRaw`
        INSERT IGNORE INTO likes (user_id, version_id, created_at) VALUES (${user.id}, ${versionId}, ${this.clock()})`;
      const updated =
        inserted === 1
          ? await tx.graffVersion.update({
              where: { id: versionId },
              data: { likeCount: { increment: 1 } },
            })
          : await tx.graffVersion.findUniqueOrThrow({ where: { id: versionId } });
      return updated.likeCount;
    });
    return { liked: true, likeCount };
  }

  async unlike(user: User, versionId: string): Promise<LikeResponse> {
    const likeCount = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM graff_versions WHERE id = ${versionId} FOR UPDATE`;
      const { count } = await tx.like.deleteMany({ where: { userId: user.id, versionId } });
      const version =
        count === 1
          ? await tx.graffVersion.update({
              where: { id: versionId },
              data: { likeCount: { decrement: 1 } },
            })
          : await tx.graffVersion.findUnique({ where: { id: versionId } });
      if (version === null) throw notFound();
      return version.likeCount;
    });
    return { liked: false, likeCount };
  }

  /** Traits publiés d'une version, pour la relecture animée. */
  async timelapse(versionId: string): Promise<Uint8Array> {
    const version = await this.db.graffVersion.findUnique({ where: { id: versionId } });
    if (version === null || version.hidden) throw notFound();
    const bytes = await this.storage.get(version.strokesKey);
    if (bytes === null) throw notFound();
    return bytes;
  }

  async latest(limit = 30): Promise<GraffCard[]> {
    const versions = await this.db.graffVersion.findMany({
      where: VISIBLE,
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: CARD_INCLUDE,
    });
    return versions.map((v) => this.card(v));
  }

  /** Les plus aimés de la semaine : likes reçus ces 7 derniers jours. */
  async topOfWeek(limit = 30): Promise<GraffCard[]> {
    const since = new Date(this.clock().getTime() - 7 * DAY);
    const ranking = await this.db.like.groupBy({
      by: ['versionId'],
      where: { createdAt: { gte: since }, version: VISIBLE },
      _count: { versionId: true },
      orderBy: [{ _count: { versionId: 'desc' } }, { versionId: 'asc' }],
      take: limit,
    });
    const versions = await this.db.graffVersion.findMany({
      where: { id: { in: ranking.map((r) => r.versionId) } },
      include: CARD_INCLUDE,
    });
    const byId = new Map(versions.map((v) => [v.id, v]));
    return ranking.flatMap((r) => {
      const v = byId.get(r.versionId);
      return v === undefined ? [] : [this.card(v)];
    });
  }

  /** « Trouve-moi un mur » : un mur libre accessible à pied (pas les faces extérieures de la façade). */
  async randomFreeWall(): Promise<{ wallCode: string; floorIndex: number } | null> {
    const rows = await this.db.$queryRaw<{ code: string; floorIndex: number }[]>`
      SELECT w.code AS code, f.\`index\` AS floorIndex
      FROM walls w
      JOIN zones z ON z.id = w.zone_id
      JOIN floors f ON f.id = z.floor_id
      LEFT JOIN wall_locks l ON l.wall_id = w.id
      WHERE w.status = 'FREE' AND l.wall_id IS NULL AND z.kind <> 'FACADE'
      ORDER BY RAND()
      LIMIT 1`;
    const row = rows[0];
    return row === undefined ? null : { wallCode: row.code, floorIndex: row.floorIndex };
  }

  async profile(pseudo: string): Promise<Profile> {
    const user = await this.db.user.findUnique({ where: { pseudoLower: pseudo.toLowerCase() } });
    if (user === null)
      throw new AppError(404, 'NOT_FOUND', `Aucun graffeur ne s’appelle « ${pseudo} ».`);
    const [graffs, likes] = await Promise.all([
      this.db.graffVersion.findMany({
        where: { ...VISIBLE, authorId: user.id },
        orderBy: { createdAt: 'desc' },
        include: CARD_INCLUDE,
      }),
      this.db.graffVersion.aggregate({
        where: { authorId: user.id, hidden: false },
        _sum: { likeCount: true },
      }),
    ]);
    return {
      pseudo: user.pseudo,
      bio: user.bio,
      memberSince: user.createdAt.toISOString(),
      totalLikes: likes._sum.likeCount ?? 0,
      graffs: graffs.map((v) => this.card(v)),
    };
  }

  async updateBio(user: User, bio: string | null): Promise<void> {
    await this.db.user.update({ where: { id: user.id }, data: { bio } });
  }
}
