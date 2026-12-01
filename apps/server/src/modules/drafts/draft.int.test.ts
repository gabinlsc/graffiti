import { randomUUID } from 'node:crypto';
import {
  type LayerMetaDto,
  type Stroke,
  apiErrorSchema,
  decodeStrokes,
  draftResponseSchema,
  draftSavedSchema,
  encodeStrokes,
  lockGrantSchema,
  myDraftsResponseSchema,
  quantizeStroke,
} from '@opengraffiti/shared';
import { deflateSync } from 'fflate';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY } from '../../lib/clock.js';
import { type TestApp, cookieFor, createTestApp } from '../../test/app.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../../test/db.js';

const db = createTestDatabase();
const WALL = 'B1-F00-Z01-W01';
const LAYERS: LayerMetaDto[] = [
  {
    slot: 0,
    name: 'Calque 1',
    visible: true,
    locked: false,
    opacity: 1,
    blend: 'normal',
    sketch: false,
  },
  {
    slot: 7,
    name: 'Esquisse',
    visible: true,
    locked: false,
    opacity: 0.6,
    blend: 'normal',
    sketch: true,
  },
];

function stroke(seed: number, layer = 0): Stroke {
  return quantizeStroke({
    tool: 'spray',
    layer,
    seed,
    color: [255, 43, 214],
    size: 12,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [
      { x: 10 + seed, y: 20, p: 0.5, t: 0 },
      { x: 50, y: 60 + seed, p: 0.6, t: 40 },
    ],
  });
}

const b64 = (strokes: Stroke[]) => Buffer.from(encodeStrokes(strokes)).toString('base64');

describe('brouillons', () => {
  let t: TestApp;
  let alice: string;
  let grant: ReturnType<typeof lockGrantSchema.parse>;

  beforeEach(async () => {
    await resetDatabase(db);
    await createWall(db, WALL);
    t = await createTestApp(db);
    alice = await cookieFor(t, (await createUser(db, 'alice', { verified: true })).id);
    grant = lockGrantSchema.parse(
      (
        await t.request(
          'POST',
          `/api/v1/walls/${WALL}/lock`,
          { editSessionId: randomUUID() },
          alice,
        )
      ).json(),
    );
  });

  afterEach(async () => {
    await t.app.close();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const code = (res: { json: () => unknown }) => apiErrorSchema.parse(res.json()).error.code;
  const save = (keep: number, strokes: Stroke[], g = grant, cookie = alice) =>
    t.request(
      'PATCH',
      `/api/v1/walls/${WALL}/draft`,
      { token: g.token, version: g.version, keep, strokes: b64(strokes), layers: LAYERS },
      cookie,
    );
  const serverStrokes = async () => {
    const res = await t.app.inject({
      url: `/api/v1/walls/${WALL}/draft/strokes`,
      headers: { cookie: alice },
    });
    expect(res.statusCode).toBe(200);
    return decodeStrokes(new Uint8Array(res.rawPayload));
  };

  it('crée le brouillon au premier enregistrement et le restitue à l’identique', async () => {
    const none = draftResponseSchema.parse(
      (await t.request('GET', `/api/v1/walls/${WALL}/draft`, undefined, alice)).json(),
    );
    expect(none.draft).toBeNull();

    const res = await save(0, [stroke(1), stroke(2, 7)]);
    expect(res.statusCode).toBe(200);
    expect(draftSavedSchema.parse(res.json()).strokeCount).toBe(2);

    const { draft } = draftResponseSchema.parse(
      (await t.request('GET', `/api/v1/walls/${WALL}/draft`, undefined, alice)).json(),
    );
    expect(draft).toMatchObject({
      status: 'ACTIVE',
      strokeCount: 2,
      lockVersion: grant.version,
      layers: LAYERS,
    });
    expect(await serverStrokes()).toEqual([stroke(1), stroke(2, 7)]);
  });

  it('ajoute par delta et tient compte des annulations', async () => {
    await save(0, [stroke(1), stroke(2), stroke(3)]);
    await save(3, [stroke(4)]);
    expect((await serverStrokes()).map((s) => s.seed)).toEqual([1, 2, 3, 4]);
    // L'utilisateur a annulé deux traits puis en a peint un autre.
    await save(2, [stroke(5)]);
    expect((await serverStrokes()).map((s) => s.seed)).toEqual([1, 2, 5]);
  });

  it('signale un décalage avec le brouillon enregistré', async () => {
    await save(0, [stroke(1)]);
    const res = await save(5, [stroke(2)]);
    expect(res.statusCode).toBe(409);
    expect(apiErrorSchema.parse(res.json()).error).toMatchObject({
      code: 'DRAFT_CONFLICT',
      details: { strokeCount: 1 },
    });
  });

  it('refuse les sauvegardes d’un onglet dépossédé, et continue le brouillon dans le nouvel onglet', async () => {
    await save(0, [stroke(1)]);
    const newTab = lockGrantSchema.parse(
      (
        await t.request(
          'POST',
          `/api/v1/walls/${WALL}/lock/takeover`,
          { editSessionId: randomUUID() },
          alice,
        )
      ).json(),
    );
    const stale = await save(1, [stroke(2)]);
    expect(code(stale)).toBe('LOCK_INVALID');
    // Même jeton, ancienne version : refusé aussi.
    const oldVersion = await save(1, [stroke(2)], { ...newTab, version: grant.version });
    expect(code(oldVersion)).toBe('LOCK_INVALID');

    expect((await save(1, [stroke(3)], newTab)).statusCode).toBe(200);
    expect((await serverStrokes()).map((s) => s.seed)).toEqual([1, 3]);
    expect(await db.draft.count()).toBe(1);
  });

  it('refuse des données invalides', async () => {
    const garbage = await t.request(
      'PATCH',
      `/api/v1/walls/${WALL}/draft`,
      {
        token: grant.token,
        version: grant.version,
        keep: 0,
        strokes: Buffer.from('pas des traits').toString('base64'),
        layers: LAYERS,
      },
      alice,
    );
    expect(code(garbage)).toBe('VALIDATION_FAILED');
    expect(code(await save(0, [stroke(1, 3)]))).toBe('VALIDATION_FAILED');
  });

  it('exige un email vérifié et ne montre jamais le brouillon d’un autre', async () => {
    const bob = await cookieFor(t, (await createUser(db, 'bob', { verified: true })).id);
    await save(0, [stroke(1)]);
    expect(code(await save(1, [stroke(2)], grant, bob))).toBe('LOCK_INVALID');
    const other = draftResponseSchema.parse(
      (await t.request('GET', `/api/v1/walls/${WALL}/draft`, undefined, bob)).json(),
    );
    expect(other.draft).toBeNull();
    const unverified = await cookieFor(t, (await createUser(db, 'novice')).id);
    expect(code(await save(0, [stroke(1)], grant, unverified))).toBe('EMAIL_NOT_VERIFIED');
  });

  it('garde les instantanés de calques valides et écarte ceux dépassés par une annulation', async () => {
    await save(0, [stroke(1), stroke(2), stroke(3)]);
    const pixels = deflateSync(new Uint8Array(1024 * 768 * 4));
    const put = (count: number, data = pixels) =>
      t.request(
        'PUT',
        `/api/v1/walls/${WALL}/draft/snapshots/0`,
        {
          token: grant.token,
          version: grant.version,
          slotStrokeCount: count,
          data: Buffer.from(data).toString('base64'),
        },
        alice,
      );
    expect(code(await put(3, deflateSync(new Uint8Array(10))))).toBe('VALIDATION_FAILED');
    expect(code(await put(9))).toBe('DRAFT_CONFLICT');
    expect((await put(3)).statusCode).toBe(204);

    const back = await t.app.inject({
      url: `/api/v1/walls/${WALL}/draft/snapshots/0`,
      headers: { cookie: alice },
    });
    expect(new Uint8Array(back.rawPayload)).toEqual(pixels);

    await save(1, []);
    const { draft } = draftResponseSchema.parse(
      (await t.request('GET', `/api/v1/walls/${WALL}/draft`, undefined, alice)).json(),
    );
    expect(draft?.snapshots).toEqual([]);
  });

  it('conserve un brouillon abandonné 24 h, exportable, puis le supprime', async () => {
    await save(0, [stroke(1)]);
    await t.request('DELETE', `/api/v1/walls/${WALL}/lock`, { token: grant.token }, alice);

    const mine = myDraftsResponseSchema.parse(
      (await t.request('GET', '/api/v1/me/drafts', undefined, alice)).json(),
    );
    expect(mine.drafts).toHaveLength(1);
    const draft = mine.drafts[0];
    expect(draft).toMatchObject({
      wallCode: WALL,
      status: 'ABANDONED',
      strokeCount: 1,
      floorIndex: 0,
    });
    const exported = await t.app.inject({
      url: `/api/v1/me/drafts/${draft?.id ?? ''}/strokes`,
      headers: { cookie: alice },
    });
    expect(decodeStrokes(new Uint8Array(exported.rawPayload))).toEqual([stroke(1)]);

    t.clock.advance(DAY + 1000);
    expect(await t.app.services.drafts.purgeExpired()).toBe(1);
    expect(await db.draft.count()).toBe(0);
    const gone = myDraftsResponseSchema.parse(
      (await t.request('GET', '/api/v1/me/drafts', undefined, alice)).json(),
    );
    expect(gone.drafts).toEqual([]);
  });
});
