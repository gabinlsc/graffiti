import type { publishBodySchema } from '@opengraffiti/shared';
import {
  type GraffVersionDto,
  PUBLISH_RENDER_TIMEOUT_MS,
  type WallPublishedEvent,
  encodeStrokes,
  layersSchema,
} from '@opengraffiti/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { z } from 'zod';
import type { Database } from '../../db/prisma.js';
import type { GraffVersion, User } from '../../generated/prisma/client.js';
import type { Clock } from '../../lib/clock.js';
import { randomToken } from '../../lib/crypto.js';
import { AppError } from '../../plugins/errors.js';
import type { StorageDriver } from '../../storage/storage.js';
import type { LockService } from '../locks/lock.service.js';
import { encodeGraff } from './images.js';
import { publishedLayers } from './render.js';
import { type GraffRenderer, RenderTimeoutError } from './renderer.js';

type PublishInput = z.output<typeof publishBodySchema>;

export interface PublishNotifier {
  wallPublished(buildingId: number, event: WallPublishedEvent): void;
}

type VersionWithAuthor = GraffVersion & { author: { pseudo: string } };

export function toVersionDto(
  version: VersionWithAuthor,
  wallCode: string,
  currentVersionId: string | null,
  mediaBaseUrl: string,
): GraffVersionDto {
  const media = (key: string) => `${mediaBaseUrl}/${key}`;
  return {
    id: version.id,
    wallCode,
    title: version.title,
    description: version.description,
    tags: Array.isArray(version.tags)
      ? version.tags.filter((t): t is string => typeof t === 'string')
      : [],
    author: { pseudo: version.author.pseudo },
    likeCount: version.likeCount,
    hidden: version.hidden,
    publishedAt: version.createdAt.toISOString(),
    textures: version.hidden
      ? null
      : {
          thumb: media(version.thumbKey),
          medium: media(version.mediumKey),
          full: media(version.fullKey),
        },
    current: version.id === currentVersionId,
  };
}

/**
 * Publication d'un graff :
 * 1. verrou vérifié (jeton + version), brouillon relu ;
 * 2. re-rendu serveur depuis les traits, dans un fil dédié, 20 s au plus ;
 * 3. trois images WebP (pleine taille, moyenne, vignette) ;
 * 4. en une transaction : version créée, mur publié, verrou et brouillon supprimés ;
 * 5. diffusion à tout le bâtiment.
 * Si le rendu échoue, rien n'est modifié : le verrou reste valide et l'on peut réessayer.
 */
export class PublishService {
  constructor(
    private readonly db: Database,
    private readonly storage: StorageDriver,
    private readonly locks: LockService,
    private readonly renderer: GraffRenderer,
    private readonly notifier: PublishNotifier,
    private readonly clock: Clock,
    private readonly mediaBaseUrl: string,
    private readonly log: FastifyBaseLogger,
  ) {}

  async publish(user: User, wallCode: string, input: PublishInput): Promise<GraffVersionDto> {
    const lock = await this.locks.verify(user, wallCode, input.token, input.version);
    const draft = await this.db.draft.findFirst({
      where: { wallId: lock.wallId, userId: user.id, status: 'ACTIVE' },
    });
    if (draft === null || draft.strokeCount === 0) {
      throw new AppError(409, 'NOTHING_TO_PUBLISH', 'Il n’y a encore rien à publier sur ce mur.');
    }
    const strokes = await this.storage.get(draft.strokesKey);
    if (strokes === null)
      throw new AppError(
        409,
        'NOTHING_TO_PUBLISH',
        'Brouillon introuvable : enregistre puis réessaie.',
      );
    const wall = await this.db.wall.findUniqueOrThrow({
      where: { id: lock.wallId },
      include: { zone: { select: { floor: { select: { index: true, buildingId: true } } } } },
    });
    const layers = layersSchema.parse(draft.layersMeta);

    const started = Date.now();
    let rendered;
    try {
      rendered = await this.renderer.render(
        { width: wall.canvasW, height: wall.canvasH, layers, strokes },
        PUBLISH_RENDER_TIMEOUT_MS,
      );
    } catch (error) {
      this.log.error({ err: error, wallCode }, 'Échec du rendu de publication');
      throw new AppError(
        503,
        'RENDER_FAILED',
        error instanceof RenderTimeoutError
          ? 'Le rendu de ton graff a pris trop de temps. Ton mur reste réservé : réessaie dans un instant.'
          : 'Le rendu de ton graff a échoué. Ton mur reste réservé : réessaie dans un instant.',
      );
    }
    if (rendered.strokes.length === 0) {
      throw new AppError(
        409,
        'NOTHING_TO_PUBLISH',
        'Tous tes traits sont sur l’esquisse ou des calques masqués.',
      );
    }

    const images = await encodeGraff(rendered.rgba, wall.canvasW, wall.canvasH);
    const folder = `graffs/${String(wall.id)}/${randomToken()
      .slice(0, 16)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, 'x')}`;
    const keys = {
      strokesKey: `${folder}/strokes.bin`,
      fullKey: `${folder}/full.webp`,
      mediumKey: `${folder}/medium.webp`,
      thumbKey: `${folder}/thumb.webp`,
    };
    await Promise.all([
      this.storage.put(keys.strokesKey, encodeStrokes(rendered.strokes)),
      this.storage.put(keys.fullKey, images.full),
      this.storage.put(keys.mediumKey, images.medium),
      this.storage.put(keys.thumbKey, images.thumb),
    ]);

    let version: VersionWithAuthor;
    try {
      version = await this.db.$transaction(async (tx) => {
        // Le verrou ne doit pas avoir changé de main pendant le rendu.
        const rows = await tx.$queryRaw<{ version: number }[]>`
          SELECT version FROM wall_locks WHERE wall_id = ${wall.id} AND token = ${input.token} FOR UPDATE`;
        if (rows[0]?.version !== input.version) {
          throw new AppError(409, 'LOCK_INVALID', 'Ta réservation de ce mur n’est plus valable.');
        }
        const created = await tx.graffVersion.create({
          data: {
            wallId: wall.id,
            authorId: user.id,
            title: input.title,
            description: input.description,
            tags: input.tags,
            layers: publishedLayers(layers),
            ...keys,
            createdAt: this.clock(),
          },
          include: { author: { select: { pseudo: true } } },
        });
        await tx.wall.update({
          where: { id: wall.id },
          data: { status: 'PUBLISHED', currentVersionId: created.id },
        });
        await tx.wallLock.delete({ where: { wallId: wall.id } });
        await tx.draft.delete({ where: { id: draft.id } });
        return created;
      });
    } catch (error) {
      await this.storage.deletePrefix(`${folder}/`);
      throw error;
    }
    await this.storage.deletePrefix(`drafts/${draft.id}/`);

    this.log.info(
      {
        wallCode,
        versionId: version.id,
        strokes: rendered.strokes.length,
        renderMs: Date.now() - started,
        layers: publishedLayers(layers).length,
      },
      'Graff publié',
    );
    this.notifier.wallPublished(wall.zone.floor.buildingId, {
      wallId: wall.id,
      wallCode,
      floorIndex: wall.zone.floor.index,
      versionId: version.id,
      author: { pseudo: version.author.pseudo },
      title: version.title,
      thumbUrl: `${this.mediaBaseUrl}/${version.thumbKey}`,
    });
    await this.locks.broadcast([wall.id]);
    return toVersionDto(version, wallCode, version.id, this.mediaBaseUrl);
  }

  /** Strates d'un mur : toutes ses versions publiées, la plus récente d'abord. */
  async versions(wallCode: string): Promise<GraffVersionDto[]> {
    const wall = await this.db.wall.findUnique({
      where: { code: wallCode },
      include: {
        versions: {
          orderBy: { createdAt: 'desc' },
          include: { author: { select: { pseudo: true } } },
        },
      },
    });
    if (wall === null) throw new AppError(404, 'NOT_FOUND', `Le mur ${wallCode} n’existe pas.`);
    return wall.versions.map((v) =>
      toVersionDto(v, wallCode, wall.currentVersionId, this.mediaBaseUrl),
    );
  }
}
