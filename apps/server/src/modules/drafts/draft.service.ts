import {
  DRAFT_LIMITS,
  type DraftDeltaBody,
  type DraftDto,
  type DraftSaved,
  type LayerMetaDto,
  type MyDraft,
  STROKE_LIMITS,
  StrokeCodecError,
  decodeStrokes,
  encodeStrokes,
  layersSchema,
} from '@opengraffiti/shared';
import type { FastifyBaseLogger } from 'fastify';
import { inflateSync } from 'fflate';
import { z } from 'zod';
import type { Database } from '../../db/prisma.js';
import type { Draft, User } from '../../generated/prisma/client.js';
import type { Clock } from '../../lib/clock.js';
import { AppError } from '../../plugins/errors.js';
import type { StorageDriver } from '../../storage/storage.js';
import type { LockService } from '../locks/lock.service.js';

const snapshotEntrySchema = z.object({
  slot: z.number().int(),
  slotStrokeCount: z.number().int(),
  key: z.string(),
});
const snapshotsSchema = z.array(snapshotEntrySchema);
type SnapshotEntry = z.infer<typeof snapshotEntrySchema>;

function snapshotsOf(draft: Draft): SnapshotEntry[] {
  const parsed = snapshotsSchema.safeParse(draft.snapshotKeys);
  return parsed.success ? parsed.data : [];
}

function layersOf(draft: Draft): LayerMetaDto[] {
  return layersSchema.parse(draft.layersMeta);
}

function decodeBase64(value: string, maxBytes: number): Uint8Array {
  const bytes = new Uint8Array(Buffer.from(value, 'base64'));
  if (bytes.length > maxBytes)
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Envoi trop volumineux.');
  return bytes;
}

/**
 * Brouillons : traits enregistrés au fil de la peinture, par delta, et instantanés de
 * calques pour recharger vite. Toute écriture exige un verrou valide (jeton + version) :
 * un onglet dépossédé ne peut plus rien enregistrer.
 */
export class DraftService {
  constructor(
    private readonly db: Database,
    private readonly storage: StorageDriver,
    private readonly locks: LockService,
    private readonly clock: Clock,
    private readonly log: FastifyBaseLogger,
  ) {}

  private toDto(draft: Draft, wallCode: string): DraftDto {
    return {
      id: draft.id,
      wallCode,
      status: draft.status,
      lockVersion: draft.lockVersion,
      strokeCount: draft.strokeCount,
      layers: layersOf(draft),
      snapshots: snapshotsOf(draft).map(({ slot, slotStrokeCount }) => ({ slot, slotStrokeCount })),
      updatedAt: draft.updatedAt.toISOString(),
      expiresAt: draft.expiresAt?.toISOString() ?? null,
    };
  }

  private async activeDraft(userId: string, wallCode: string): Promise<Draft | null> {
    return this.db.draft.findFirst({
      where: { userId, status: 'ACTIVE', wall: { code: wallCode } },
      orderBy: { updatedAt: 'desc' },
    });
  }

  /** Brouillon en cours de l'utilisateur sur ce mur (pour reprendre la peinture). */
  async getForWall(user: User, wallCode: string): Promise<DraftDto | null> {
    const draft = await this.activeDraft(user.id, wallCode);
    return draft === null ? null : this.toDto(draft, wallCode);
  }

  private async readStrokes(draft: Draft): Promise<Uint8Array> {
    const bytes = await this.storage.get(draft.strokesKey);
    return bytes ?? encodeStrokes([]);
  }

  async strokesForWall(user: User, wallCode: string): Promise<Uint8Array> {
    const draft = await this.activeDraft(user.id, wallCode);
    if (draft === null) throw new AppError(404, 'NOT_FOUND', 'Aucun brouillon sur ce mur.');
    return this.readStrokes(draft);
  }

  /** Traits d'un brouillon (actif ou abandonné) de l'utilisateur, pour l'export. */
  async strokesById(user: User, draftId: string): Promise<Uint8Array> {
    const draft = await this.db.draft.findFirst({ where: { id: draftId, userId: user.id } });
    if (draft === null)
      throw new AppError(404, 'NOT_FOUND', 'Ce brouillon n’existe pas ou a expiré.');
    return this.readStrokes(draft);
  }

  async snapshotForWall(user: User, wallCode: string, slot: number): Promise<Uint8Array> {
    const draft = await this.activeDraft(user.id, wallCode);
    const entry = draft === null ? undefined : snapshotsOf(draft).find((s) => s.slot === slot);
    const bytes = entry === undefined ? null : await this.storage.get(entry.key);
    if (bytes === null) throw new AppError(404, 'NOT_FOUND', 'Aucun instantané pour ce calque.');
    return bytes;
  }

  /**
   * Sauvegarde par delta : on garde les `keep` premiers traits enregistrés, on ajoute les
   * nouveaux. Le verrou du mur est verrouillé en base pendant l'opération : deux sauvegardes
   * simultanées s'exécutent l'une après l'autre, et une reprise d'onglet ne peut pas s'intercaler.
   */
  async save(user: User, wallCode: string, body: DraftDeltaBody): Promise<DraftSaved> {
    const lock = await this.locks.verify(user, wallCode, body.token, body.version);
    const delta = decodeBase64(body.strokes, DRAFT_LIMITS.deltaBytes);
    let added;
    try {
      added = decodeStrokes(delta);
    } catch (error) {
      if (error instanceof StrokeCodecError)
        throw new AppError(400, 'VALIDATION_FAILED', error.message);
      throw error;
    }
    const slots = new Set(body.layers.map((l) => l.slot));
    if (added.some((s) => !slots.has(s.layer))) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Un trait vise un calque inexistant.');
    }

    return this.db.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<{ version: number }[]>`
          SELECT version FROM wall_locks WHERE wall_id = ${lock.wallId} AND token = ${body.token} FOR UPDATE`;
        if (rows[0]?.version !== body.version) {
          throw new AppError(409, 'LOCK_INVALID', 'Ta réservation de ce mur n’est plus valable.');
        }
        let draft = await tx.draft.findFirst({
          where: { userId: user.id, wallId: lock.wallId, status: 'ACTIVE' },
        });
        if (draft === null) {
          const created = await tx.draft.create({
            data: {
              wallId: lock.wallId,
              userId: user.id,
              lockVersion: lock.version,
              strokesKey: 'pending',
              layersMeta: body.layers,
              snapshotKeys: [],
            },
          });
          draft = await tx.draft.update({
            where: { id: created.id },
            data: { strokesKey: `drafts/${created.id}/strokes.bin` },
          });
        } else {
          // Verrouille la ligne du brouillon : les sauvegardes passent une par une.
          await tx.$queryRaw`SELECT id FROM drafts WHERE id = ${draft.id} FOR UPDATE`;
        }

        if (body.keep > draft.strokeCount) {
          throw new AppError(
            409,
            'DRAFT_CONFLICT',
            'Le brouillon enregistré ne correspond plus : renvoie tes traits.',
            {
              strokeCount: draft.strokeCount,
            },
          );
        }
        const kept =
          body.keep === 0 ? [] : decodeStrokes(await this.readStrokes(draft)).slice(0, body.keep);
        const all = [...kept, ...added];
        if (all.length > STROKE_LIMITS.maxStrokes) {
          throw new AppError(
            413,
            'PAYLOAD_TOO_LARGE',
            'Ce mur a atteint le nombre maximal de traits.',
          );
        }
        await this.storage.put(draft.strokesKey, encodeStrokes(all));

        // Les instantanés pris après des traits annulés depuis ne sont plus valables.
        const perSlot = new Map<number, number>();
        for (const stroke of all) perSlot.set(stroke.layer, (perSlot.get(stroke.layer) ?? 0) + 1);
        const keptSnapshots = snapshotsOf(draft).filter(
          (s) => slots.has(s.slot) && s.slotStrokeCount <= (perSlot.get(s.slot) ?? 0),
        );
        const saved = await tx.draft.update({
          where: { id: draft.id },
          data: {
            strokeCount: all.length,
            layersMeta: body.layers,
            lockVersion: lock.version,
            snapshotKeys: keptSnapshots,
            updatedAt: this.clock(),
          },
        });
        return { strokeCount: saved.strokeCount, updatedAt: saved.updatedAt.toISOString() };
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  /** Instantané d'un calque (pixels RGBA compressés), vérifié avant d'être conservé. */
  async saveSnapshot(
    user: User,
    wallCode: string,
    slot: number,
    body: { token: string; version: number; slotStrokeCount: number; data: string },
  ): Promise<void> {
    const lock = await this.locks.verify(user, wallCode, body.token, body.version);
    const draft = await this.activeDraft(user.id, wallCode);
    if (draft === null)
      throw new AppError(409, 'DRAFT_CONFLICT', 'Enregistre tes traits avant l’instantané.');
    const wall = await this.db.wall.findUniqueOrThrow({ where: { id: lock.wallId } });
    const bytes = decodeBase64(body.data, DRAFT_LIMITS.snapshotBytes);
    let pixels: Uint8Array;
    try {
      pixels = inflateSync(bytes);
    } catch {
      throw new AppError(400, 'VALIDATION_FAILED', 'Instantané illisible.');
    }
    if (pixels.length !== wall.canvasW * wall.canvasH * 4) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Instantané aux mauvaises dimensions.');
    }
    const counts = decodeStrokes(await this.readStrokes(draft)).filter(
      (s) => s.layer === slot,
    ).length;
    if (body.slotStrokeCount > counts) {
      throw new AppError(409, 'DRAFT_CONFLICT', 'Instantané en avance sur les traits enregistrés.');
    }
    const key = `drafts/${draft.id}/layer-${String(slot)}.bin`;
    await this.storage.put(key, bytes);
    const entries = snapshotsOf(draft).filter((s) => s.slot !== slot);
    entries.push({ slot, slotStrokeCount: body.slotStrokeCount, key });
    await this.db.draft.update({ where: { id: draft.id }, data: { snapshotKeys: entries } });
  }

  /** « Mes brouillons » : en cours, et abandonnés encore conservés. */
  async listMine(user: User): Promise<MyDraft[]> {
    const now = this.clock();
    const drafts = await this.db.draft.findMany({
      where: {
        userId: user.id,
        OR: [{ status: 'ACTIVE' }, { status: 'ABANDONED', expiresAt: { gt: now } }],
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        wall: {
          select: {
            code: true,
            canvasW: true,
            canvasH: true,
            zone: { select: { floor: { select: { index: true } } } },
          },
        },
      },
    });
    return drafts.map((draft) => ({
      ...this.toDto(draft, draft.wall.code),
      floorIndex: draft.wall.zone.floor.index,
      canvasW: draft.wall.canvasW,
      canvasH: draft.wall.canvasH,
    }));
  }

  /** Supprime les brouillons abandonnés dont le délai de conservation est passé. */
  async purgeExpired(): Promise<number> {
    const expired = await this.db.draft.findMany({
      where: { status: 'ABANDONED', expiresAt: { lt: this.clock() } },
      select: { id: true },
    });
    for (const { id } of expired) {
      await this.storage.deletePrefix(`drafts/${id}/`);
      await this.db.draft.delete({ where: { id } });
    }
    if (expired.length > 0)
      this.log.info({ count: expired.length }, 'Brouillons expirés supprimés');
    return expired.length;
  }
}
