import { randomUUID } from 'node:crypto';
import {
  type LayerMetaDto,
  type Stroke,
  encodeStrokes,
  lockGrantSchema,
  publishResponseSchema,
  quantizeStroke,
} from '@opengraffiti/shared';
import type { TestApp } from './app.js';

export const TEST_LAYERS: LayerMetaDto[] = [
  {
    slot: 0,
    name: 'Calque 1',
    visible: true,
    locked: false,
    opacity: 1,
    blend: 'normal',
    sketch: false,
  },
];

export function testStroke(seed: number): Stroke {
  return quantizeStroke({
    tool: 'marker',
    layer: 0,
    seed,
    color: [255, 43, 214],
    size: 16,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: [
      { x: 50, y: 50 + seed, p: 0.5, t: 0 },
      { x: 400, y: 300, p: 0.5, t: 80 },
    ],
  });
}

/** Réserve, enregistre et publie un graff par l'API, comme le ferait l'éditeur. */
export async function publishVia(
  t: TestApp,
  cookie: string,
  wallCode: string,
  title: string | null = null,
) {
  const grant = lockGrantSchema.parse(
    (
      await t.request(
        'POST',
        `/api/v1/walls/${wallCode}/lock`,
        { editSessionId: randomUUID() },
        cookie,
      )
    ).json(),
  );
  await t.request(
    'PATCH',
    `/api/v1/walls/${wallCode}/draft`,
    {
      token: grant.token,
      version: grant.version,
      keep: 0,
      strokes: Buffer.from(encodeStrokes([testStroke(1), testStroke(2)])).toString('base64'),
      layers: TEST_LAYERS,
    },
    cookie,
  );
  const res = await t.request(
    'POST',
    `/api/v1/walls/${wallCode}/publish`,
    { token: grant.token, version: grant.version, title, description: null, tags: [] },
    cookie,
  );
  return publishResponseSchema.parse(res.json()).version;
}
