import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  apiErrorSchema,
  decodeStrokes,
  graffDetailSchema,
  graffListSchema,
  likeResponseSchema,
  profileSchema,
  randomWallSchema,
} from '@opengraffiti/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY } from '../../lib/clock.js';
import { type TestApp, cookieFor, createTestApp } from '../../test/app.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../../test/db.js';
import { TEST_LAYERS, publishVia, testStroke } from '../../test/publish.js';

const db = createTestDatabase();

describe('social', () => {
  let t: TestApp;
  let alice: string;
  let bob: string;

  beforeEach(async () => {
    await resetDatabase(db);
    for (const code of ['B1-F00-Z01-W01', 'B1-F00-Z01-W02', 'B1-F00-Z01-W03'])
      await createWall(db, code);
    t = await createTestApp(db);
    alice = await cookieFor(t, (await createUser(db, 'alice', { verified: true })).id);
    bob = await cookieFor(t, (await createUser(db, 'bob', { verified: true })).id);
  });

  afterEach(async () => {
    await t.app.close();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const like = (id: string, cookie?: string, method: 'POST' | 'DELETE' = 'POST') =>
    t.request(method, `/api/v1/graffs/${id}/like`, method === 'DELETE' ? {} : undefined, cookie);

  it('compte un seul j’aime par personne, et le retire', async () => {
    const graff = await publishVia(t, alice, 'B1-F00-Z01-W01', 'Néons');
    expect(apiErrorSchema.parse((await like(graff.id)).json()).error.code).toBe('UNAUTHORIZED');

    const results = await Promise.all([
      like(graff.id, bob),
      like(graff.id, bob),
      like(graff.id, alice),
    ]);
    expect(results.map((r) => likeResponseSchema.parse(r.json()).liked)).toEqual([
      true,
      true,
      true,
    ]);
    expect((await db.graffVersion.findUniqueOrThrow({ where: { id: graff.id } })).likeCount).toBe(
      2,
    );

    const detail = graffDetailSchema.parse(
      (await t.request('GET', `/api/v1/graffs/${graff.id}`, undefined, bob)).json(),
    );
    expect(detail).toMatchObject({
      likedByMe: true,
      likeCount: 2,
      layers: TEST_LAYERS,
      floorIndex: 0,
    });
    const anonymous = graffDetailSchema.parse(
      (await t.request('GET', `/api/v1/graffs/${graff.id}`)).json(),
    );
    expect(anonymous.likedByMe).toBe(false);

    expect(likeResponseSchema.parse((await like(graff.id, bob, 'DELETE')).json())).toEqual({
      liked: false,
      likeCount: 1,
    });
    expect(likeResponseSchema.parse((await like(graff.id, bob, 'DELETE')).json())).toEqual({
      liked: false,
      likeCount: 1,
    });
  });

  it('refuse de liker un graff masqué ou inexistant', async () => {
    const graff = await publishVia(t, alice, 'B1-F00-Z01-W01');
    await db.graffVersion.update({ where: { id: graff.id }, data: { hidden: true } });
    expect((await like(graff.id, bob)).statusCode).toBe(404);
    expect((await like('inexistant0000', bob)).statusCode).toBe(404);
  });

  it('rejoue le time-lapse à partir des traits publiés', async () => {
    const graff = await publishVia(t, alice, 'B1-F00-Z01-W01');
    const res = await t.app.inject({ url: `/api/v1/graffs/${graff.id}/timelapse` });
    expect(res.statusCode).toBe(200);
    expect(decodeStrokes(new Uint8Array(res.rawPayload))).toEqual([testStroke(1), testStroke(2)]);
  });

  it('liste les derniers graffs et les plus aimés de la semaine', async () => {
    const first = await publishVia(t, alice, 'B1-F00-Z01-W01', 'Premier');
    t.clock.advance(60_000);
    const second = await publishVia(t, bob, 'B1-F00-Z01-W02', 'Second');
    await like(first.id, bob);
    t.clock.advance(8 * DAY);
    await like(second.id, alice);

    const latest = graffListSchema.parse(
      (await t.request('GET', '/api/v1/explore/latest')).json(),
    ).graffs;
    expect(latest.map((g) => g.title)).toEqual(['Second', 'Premier']);
    expect(latest[0]?.thumb).toMatch(/^\/media\/graffs\//);

    // Le j'aime du premier date de plus de 7 jours : seul le second compte cette semaine.
    const top = graffListSchema.parse(
      (await t.request('GET', '/api/v1/explore/top')).json(),
    ).graffs;
    expect(top.map((g) => g.title)).toEqual(['Second']);
  });

  it('propose un mur libre au hasard, ou aucun', async () => {
    await publishVia(t, alice, 'B1-F00-Z01-W01');
    const pick = randomWallSchema.parse(
      (await t.request('GET', '/api/v1/explore/random-free-wall')).json(),
    );
    expect(['B1-F00-Z01-W02', 'B1-F00-Z01-W03']).toContain(pick?.wallCode);
    await db.wall.updateMany({ data: { status: 'PUBLISHED' } });
    expect(
      randomWallSchema.parse((await t.request('GET', '/api/v1/explore/random-free-wall')).json()),
    ).toBeNull();
  });

  it('affiche un profil public et permet de modifier sa bio', async () => {
    const graff = await publishVia(t, alice, 'B1-F00-Z01-W01', 'Néons');
    await like(graff.id, bob);
    expect(
      (await t.request('PATCH', '/api/v1/me', { bio: 'Bombe à la main depuis 2003.' }, alice))
        .statusCode,
    ).toBe(204);

    const profile = profileSchema.parse((await t.request('GET', '/api/v1/users/ALICE')).json());
    expect(profile).toMatchObject({
      pseudo: 'alice',
      bio: 'Bombe à la main depuis 2003.',
      totalLikes: 1,
    });
    expect(profile.graffs.map((g) => [g.wallCode, g.title])).toEqual([['B1-F00-Z01-W01', 'Néons']]);
    expect((await t.request('GET', '/api/v1/users/personne')).statusCode).toBe(404);
    expect(
      (await t.request('PATCH', '/api/v1/me', { bio: 'x'.repeat(281) }, alice)).statusCode,
    ).toBe(400);
  });

  it('pré-remplit les balises de partage d’un mur publié', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'og-index-'));
    const indexPath = join(dir, 'index.html');
    await writeFile(
      indexPath,
      '<!doctype html><html><head><title>OpenGraffiti</title></head><body></body></html>',
    );
    const og = await createTestApp(db, { WEB_INDEX_PATH: indexPath });
    try {
      const graff = await publishVia(og, alice, 'B1-F00-Z01-W01', 'Néons <b>');
      const html = (await og.app.inject({ url: '/mur/B1-F00-Z01-W01' })).body;
      expect(html).toContain(
        '<meta property="og:title" content="Néons &lt;b&gt; par alice — OpenGraffiti" />',
      );
      expect(html).toContain(
        `content="http://localhost:5173/media/${graff.textures?.medium.replace('/media/', '') ?? ''}"`,
      );
      expect(html.match(/<title>/g)).toHaveLength(1);
      const free = (await og.app.inject({ url: '/mur/B1-F00-Z01-W02' })).body;
      expect(free).toContain('Mur libre B1-F00-Z01-W02');
      const unknown = (await og.app.inject({ url: '/mur/inconnu' })).body;
      expect(unknown).toContain('<title>OpenGraffiti</title>');
    } finally {
      await og.app.close();
    }
  });
});
