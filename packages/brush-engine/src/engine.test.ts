import { type Stroke, type StrokePoint, quantizeStroke } from '@opengraffiti/shared';
import { describe, expect, it } from 'vitest';
import { applyCoverage, compositeLayers } from './composite.js';
import { falloff, rollerDab, roundDab } from './dabs.js';
import { shapePoints, smoothPoints, walkPath } from './path.js';
import { StrokeRandom } from './random.js';
import { Coverage, type Raster, cloneRaster, createRaster, hashRaster } from './raster.js';
import { renderStroke, renderStrokes } from './render.js';
import { BUILTIN_STENCILS, maskFromAlpha, sampleMask } from './stencils.js';

const MAGENTA: [number, number, number] = [255, 43, 214];

function line(
  from: [number, number],
  to: [number, number],
  steps = 20,
  msPerStep = 16,
): StrokePoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: from[0] + ((to[0] - from[0]) * i) / steps,
    y: from[1] + ((to[1] - from[1]) * i) / steps,
    p: 0.6,
    t: i * msPerStep,
  }));
}

function stroke(overrides: Partial<Stroke> = {}): Stroke {
  return quantizeStroke({
    tool: 'spray',
    layer: 0,
    seed: 42,
    color: MAGENTA,
    size: 20,
    opacity: 1,
    cap: 'medium',
    tolerance: 0,
    stencil: null,
    points: line([20, 50], [180, 50]),
    ...overrides,
  });
}

function pixel(raster: Raster, x: number, y: number): number[] {
  const i = (y * raster.width + x) * 4;
  return Array.from(raster.data.slice(i, i + 4));
}

function alphaSum(raster: Raster, x0 = 0, y0 = 0, x1 = raster.width, y1 = raster.height): number {
  let sum = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) sum += raster.data[(y * raster.width + x) * 4 + 3] ?? 0;
  return sum;
}

function render(s: Stroke, raster = createRaster(200, 200)): Raster {
  renderStroke(raster, s);
  return raster;
}

describe('toiles', () => {
  it('refuse des dimensions invalides', () => {
    expect(() => createRaster(0, 10)).toThrow(RangeError);
    expect(() => createRaster(10.5, 10)).toThrow(RangeError);
  });

  it('copie une toile sans partager ses pixels', () => {
    const a = createRaster(2, 2);
    const b = cloneRaster(a);
    b.data[0] = 9;
    expect(a.data[0]).toBe(0);
  });

  it('calcule une empreinte stable et sensible au moindre pixel', () => {
    const a = createRaster(4, 4);
    const before = hashRaster(a);
    expect(hashRaster(createRaster(4, 4))).toBe(before);
    a.data[5] = 1;
    expect(hashRaster(a)).not.toBe(before);
  });

  it('borne la couverture à la toile', () => {
    const coverage = Coverage.around(createRaster(10, 10), -5, -5, 20, 3);
    expect([coverage.x0, coverage.y0, coverage.width, coverage.height]).toEqual([0, 0, 10, 4]);
    coverage.max(99, 99, 1);
    coverage.accumulate(-1, 0, 1);
    expect(coverage.get(99, 99)).toBe(0);
    coverage.accumulate(1, 1, 0.5);
    coverage.accumulate(1, 1, 0.5);
    expect(coverage.get(1, 1)).toBeCloseTo(0.75);
    coverage.max(1, 1, 0.1);
    expect(coverage.get(1, 1)).toBeCloseTo(0.75);
  });
});

describe('hasard déterministe', () => {
  it('rejoue la même suite pour la même graine', () => {
    const a = new StrokeRandom(7);
    const b = new StrokeRandom(7);
    expect(Array.from({ length: 10 }, () => a.next())).toEqual(
      Array.from({ length: 10 }, () => b.next()),
    );
    expect(new StrokeRandom(1).range(5, 6)).toBeGreaterThanOrEqual(5);
  });

  it('approche une loi normale centrée réduite', () => {
    const rand = new StrokeRandom(3);
    const values = Array.from({ length: 20_000 }, () => rand.gaussian());
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(variance).toBeGreaterThan(0.95);
    expect(variance).toBeLessThan(1.05);
  });
});

describe('dabs', () => {
  it('adoucit le bord selon la dureté', () => {
    expect(falloff(0, 10, 0.5)).toBe(1);
    expect(falloff(10, 10, 0.5)).toBe(0);
    expect(falloff(7.5, 10, 0.5)).toBeCloseTo(0.5);
  });

  it('dessine un disque et une bande de rouleau', () => {
    const coverage = new Coverage(0, 0, 40, 40);
    roundDab(coverage, 10, 10, 5, 1, 1);
    expect(coverage.get(10, 10)).toBe(1);
    expect(coverage.get(16, 10)).toBe(0);
    rollerDab(coverage, 30, 20, 8, 1, 1, 0, 0.6, () => 1);
    expect(coverage.get(30, 13)).toBeCloseTo(0.6);
    expect(coverage.get(34, 20)).toBe(0);
  });
});

describe('chemins', () => {
  it('pose des dabs à pas régulier, sans oublier les traits d’un point', () => {
    const seen: number[] = [];
    walkPath(line([0, 0], [10, 0], 2), 2, (dab) => seen.push(dab.x));
    expect(seen).toEqual([0, 2, 4, 6, 8, 10]);
    const single: number[] = [];
    walkPath([{ x: 3, y: 4, p: 1, t: 0 }], 2, (dab) => single.push(dab.x));
    expect(single).toEqual([3]);
    const none: number[] = [];
    walkPath([], 1, () => none.push(1));
    walkPath(
      [
        { x: 1, y: 1, p: 1, t: 0 },
        { x: 1, y: 1, p: 1, t: 10 },
      ],
      1,
      () => none.push(1),
    );
    expect(none).toEqual([]);
  });

  it('mesure la vitesse du geste', () => {
    const speeds: number[] = [];
    walkPath(line([0, 0], [100, 0], 1, 50), 50, (dab) => speeds.push(dab.speed));
    expect(speeds[0]).toBeCloseTo(2);
  });

  it('stabilise le tracé sans perdre son extrémité', () => {
    const zigzag: StrokePoint[] = Array.from({ length: 20 }, (_, i) => ({
      x: i * 5,
      y: i % 2 === 0 ? 0 : 10,
      p: 0.5,
      t: i * 10,
    }));
    expect(smoothPoints(zigzag, 0)).toEqual(zigzag);
    const smooth = smoothPoints(zigzag, 10);
    const amplitude = (pts: StrokePoint[]) =>
      Math.max(...pts.slice(5, 15).map((p) => p.y)) - Math.min(...pts.slice(5, 15).map((p) => p.y));
    expect(amplitude(smooth)).toBeLessThan(amplitude(zigzag) / 2);
    expect(smooth.at(-1)).toMatchObject({ x: 95, y: 10 });
  });

  it('génère lignes, rectangles et ellipses fermés', () => {
    expect(shapePoints('line', { x: 0, y: 0 }, { x: 3, y: 4 })).toEqual([
      { x: 0, y: 0, p: 0.5, t: 0 },
      { x: 3, y: 4, p: 0.5, t: 5 },
    ]);
    const rect = shapePoints('rect', { x: 0, y: 0 }, { x: 10, y: 5 });
    expect(rect).toHaveLength(5);
    expect(rect.at(-1)).toMatchObject({ x: 0, y: 0, t: 30 });
    const ellipse = shapePoints('ellipse', { x: 0, y: 0 }, { x: 20, y: 10 }, 1);
    expect(ellipse).toHaveLength(65);
    expect(ellipse[0]?.x).toBeCloseTo(20);
    expect(ellipse.at(-1)?.x).toBeCloseTo(20, 6);
    expect(ellipse.at(-1)?.y).toBeCloseTo(5, 6);
  });
});

describe('pochoirs', () => {
  it('fournit des formes ouvertes et fermées par endroits', () => {
    for (const [name, make] of Object.entries(BUILTIN_STENCILS)) {
      const mask = make();
      const open = mask.data.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
      expect(open, name).toBeGreaterThan(mask.data.length * 0.05);
      // Le damier est ouvert dans son coin : on vérifie l'autre case du motif.
      expect(sampleMask(mask, 0.001, 0.001) + sampleMask(mask, 0.126, 0.001), name).toBeLessThan(2);
    }
    expect(
      sampleMask(BUILTIN_STENCILS.cercle?.() ?? maskFromAlpha(1, 1, new Uint8Array(1)), 0.5, 0.5),
    ).toBe(1);
  });

  it('ne laisse rien passer hors du masque', () => {
    const mask = maskFromAlpha(2, 1, new Uint8Array([255, 0]));
    expect(sampleMask(mask, 0.25, 0.5)).toBe(1);
    expect(sampleMask(mask, 0.75, 0.5)).toBe(0);
    expect(sampleMask(mask, -0.1, 0.5)).toBe(0);
    expect(sampleMask(mask, 1, 0.5)).toBe(0);
    expect(() => maskFromAlpha(2, 2, new Uint8Array(3))).toThrow(RangeError);
  });
});

describe('bombe', () => {
  it('est déterministe : même graine, mêmes pixels ; autre graine, autres pixels', () => {
    expect(hashRaster(render(stroke()))).toBe(hashRaster(render(stroke())));
    expect(hashRaster(render(stroke({ seed: 43 })))).not.toBe(hashRaster(render(stroke())));
  });

  it('charge davantage quand le geste est lent', () => {
    const slow = alphaSum(render(stroke({ points: line([20, 50], [180, 50], 20, 80) })));
    const fast = alphaSum(render(stroke({ points: line([20, 50], [180, 50], 20, 2) })));
    expect(slow).toBeGreaterThan(fast * 1.5);
  });

  it('coule sous le point où l’on s’est arrêté plus de 400 ms', () => {
    const dwell: StrokePoint[] = [
      { x: 100, y: 40, p: 0.8, t: 0 },
      { x: 100, y: 40, p: 0.8, t: 900 },
    ];
    const withDrips = render(stroke({ points: dwell, size: 16 }));
    const below = alphaSum(withDrips, 90, 80, 110, 200);
    expect(below).toBeGreaterThan(0);
    const brief = render(stroke({ points: dwell.map((p) => ({ ...p, t: p.t / 10 })), size: 16 }));
    expect(alphaSum(brief, 90, 80, 110, 200)).toBe(0);
  });

  it('étire la dispersion de l’embout calligraphique et de l’embout large', () => {
    const point = [{ x: 100, y: 100, p: 1, t: 0 }];
    const calligraphy = render(stroke({ cap: 'calligraphy', size: 40, points: point }));
    // Embout incliné à 45° : plus de peinture sur la diagonale que sur l'autre.
    const diag = alphaSum(calligraphy, 115, 115, 125, 125) + alphaSum(calligraphy, 75, 75, 85, 85);
    const anti = alphaSum(calligraphy, 115, 75, 125, 85) + alphaSum(calligraphy, 75, 115, 85, 125);
    expect(diag).toBeGreaterThan(anti * 2);
    expect(alphaSum(render(stroke({ cap: 'wide', points: point })))).toBeGreaterThan(0);
    expect(alphaSum(render(stroke({ cap: 'fine', points: point })))).toBeGreaterThan(0);
  });
});

describe('pochoir', () => {
  const placement = { id: 'cercle', x: 50, y: 50, width: 100, height: 100 };

  it('ne peint qu’à travers les trous du pochoir', () => {
    const raster = render(
      stroke({
        tool: 'stencil',
        stencil: placement,
        size: 120,
        points: line([40, 100], [160, 100], 30, 60),
      }),
    );
    expect(alphaSum(raster, 0, 0, 200, 48)).toBe(0);
    expect(alphaSum(raster, 0, 152, 200, 200)).toBe(0);
    expect(alphaSum(raster, 50, 52, 56, 58)).toBe(0); // coin du carré, hors du cercle
    expect(alphaSum(raster, 90, 90, 110, 110)).toBeGreaterThan(0);
  });

  it('accepte un pochoir importé et ignore un pochoir inconnu', () => {
    const custom = maskFromAlpha(1, 1, new Uint8Array([255]));
    const raster = createRaster(200, 200);
    const s = stroke({ tool: 'stencil', stencil: { ...placement, id: 'perso' } });
    renderStroke(raster, s, { stencils: new Map([['perso', custom]]) });
    expect(alphaSum(raster)).toBeGreaterThan(0);
    expect(
      alphaSum(render(stroke({ tool: 'stencil', stencil: { ...placement, id: 'inconnu' } }))),
    ).toBe(0);
    expect(alphaSum(render(stroke({ tool: 'stencil', stencil: null })))).toBe(0);
  });
});

describe('marqueur, pinceau, rouleau, gomme', () => {
  it('peint un trait plein et net au marqueur', () => {
    const raster = render(stroke({ tool: 'marker' }));
    const center = pixel(raster, 100, 50);
    expect(center.slice(0, 3)).toEqual(MAGENTA);
    expect(center[3]).toBeGreaterThan(240);
    expect(pixel(raster, 100, 70)[3]).toBe(0);
  });

  it('module le pinceau par la pression', () => {
    const light = render(
      stroke({ tool: 'brush', points: line([20, 50], [180, 50]).map((p) => ({ ...p, p: 0.1 })) }),
    );
    const heavy = render(
      stroke({ tool: 'brush', points: line([20, 50], [180, 50]).map((p) => ({ ...p, p: 1 })) }),
    );
    expect(alphaSum(heavy)).toBeGreaterThan(alphaSum(light) * 2);
  });

  it('couvre une large bande semi-opaque au rouleau', () => {
    const raster = render(stroke({ tool: 'roller', size: 60 }));
    const center = pixel(raster, 100, 50);
    expect(center[3]).toBeGreaterThan(120);
    expect(center[3]).toBeLessThan(170);
    expect(pixel(raster, 100, 78)[3]).toBeGreaterThan(0);
  });

  it('efface la peinture du calque avec la gomme', () => {
    const raster = render(stroke({ tool: 'marker', size: 30 }));
    renderStroke(raster, stroke({ tool: 'eraser', size: 30 }));
    expect(pixel(raster, 100, 50)[3]).toBe(0);
  });
});

describe('pot de peinture', () => {
  function boxed(): Raster {
    // Cadre fermé de 40 × 40 au marqueur.
    const raster = createRaster(200, 200);
    for (const [a, b] of [
      [
        [60, 60],
        [140, 60],
      ],
      [
        [140, 60],
        [140, 140],
      ],
      [
        [140, 140],
        [60, 140],
      ],
      [
        [60, 140],
        [60, 60],
      ],
    ] as [[number, number], [number, number]][]) {
      renderStroke(
        raster,
        stroke({ tool: 'marker', size: 6, color: [0, 0, 0], points: line(a, b) }),
      );
    }
    return raster;
  }

  it('remplit la zone fermée sans déborder', () => {
    const raster = boxed();
    renderStroke(
      raster,
      stroke({ tool: 'fill', color: [34, 227, 240], points: [{ x: 100, y: 100, p: 1, t: 0 }] }),
    );
    expect(pixel(raster, 100, 100)).toEqual([34, 227, 240, 255]);
    expect(pixel(raster, 20, 20)[3]).toBe(0);
  });

  it('déborde du cadre avec une tolérance maximale', () => {
    const raster = boxed();
    renderStroke(
      raster,
      stroke({ tool: 'fill', tolerance: 255, points: [{ x: 100, y: 100, p: 1, t: 0 }] }),
    );
    expect(pixel(raster, 20, 20)[3]).toBe(255);
  });

  it('ignore un clic hors de la toile ou sans point', () => {
    const raster = createRaster(10, 10);
    renderStroke(raster, stroke({ tool: 'fill', points: [{ x: 50, y: 50, p: 1, t: 0 }] }));
    renderStroke(raster, { ...stroke({ tool: 'fill' }), points: [] });
    expect(alphaSum(raster)).toBe(0);
  });
});

describe('calques', () => {
  function solid(color: [number, number, number], alpha: number): Raster {
    const raster = createRaster(1, 1);
    raster.data.set([...color, alpha]);
    return raster;
  }

  it('applique les modes de fusion sur un fond opaque', () => {
    const cases: [Parameters<typeof compositeLayers>[1][number]['blend'], number[]][] = [
      ['normal', [200, 100, 50, 255]],
      ['multiply', [78, 20, 2, 255]],
      ['screen', [222, 130, 58, 255]],
      ['overlay', [157, 39, 4, 255]],
    ];
    for (const [blend, expected] of cases) {
      const target = solid([100, 50, 10], 255);
      compositeLayers(target, [
        { raster: solid([200, 100, 50], 255), opacity: 1, blend, visible: true },
      ]);
      expect(Array.from(target.data), blend).toEqual(expected);
    }
  });

  it('respecte l’opacité, la visibilité et la taille des calques', () => {
    const target = solid([0, 0, 0], 0);
    compositeLayers(target, [
      { raster: solid([255, 0, 0], 255), opacity: 0.5, blend: 'normal', visible: true },
      { raster: solid([0, 255, 0], 255), opacity: 1, blend: 'normal', visible: false },
      { raster: solid([0, 0, 255], 255), opacity: 0, blend: 'normal', visible: true },
    ]);
    expect(Array.from(target.data)).toEqual([255, 0, 0, 128]);
    expect(() =>
      compositeLayers(createRaster(2, 2), [
        { raster: solid([0, 0, 0], 255), opacity: 1, blend: 'normal', visible: true },
      ]),
    ).toThrow(RangeError);
  });

  it('ne recompose que la région demandée', () => {
    const layer = createRaster(4, 4);
    layer.data.fill(255);
    const target = createRaster(4, 4);
    compositeLayers(target, [{ raster: layer, opacity: 1, blend: 'normal', visible: true }], {
      x: 1,
      y: 1,
      width: 2,
      height: 2,
    });
    expect(pixel(target, 0, 0)[3]).toBe(0);
    expect(pixel(target, 1, 1)[3]).toBe(255);
    expect(pixel(target, 3, 3)[3]).toBe(0);
  });

  it('rejoue chaque trait sur son calque', () => {
    const layers = [createRaster(200, 200), createRaster(200, 200)];
    renderStrokes(layers, [stroke({ layer: 1, tool: 'marker' })]);
    expect(alphaSum(layers[0] ?? createRaster(1, 1))).toBe(0);
    expect(alphaSum(layers[1] ?? createRaster(1, 1))).toBeGreaterThan(0);
    expect(() => {
      renderStrokes(layers, [stroke({ layer: 5 })]);
    }).toThrow(RangeError);
  });

  it('peint par-dessus une peinture existante', () => {
    const raster = solid([0, 0, 255], 255);
    const coverage = new Coverage(0, 0, 1, 1);
    coverage.max(0, 0, 1);
    applyCoverage(raster, coverage, [255, 0, 0], 0.5, 'paint');
    expect(Array.from(raster.data)).toEqual([128, 0, 128, 255]);
    applyCoverage(raster, coverage, [0, 0, 0], 0.5, 'erase');
    expect(raster.data[3]).toBe(128);
  });
});

describe('non-régression', () => {
  /**
   * Empreinte d'une scène de référence. Si elle change, des graffs déjà publiés ne
   * seraient plus rendus à l'identique : ne la mettre à jour qu'en connaissance de cause.
   */
  it('rend la scène de référence à l’identique', () => {
    const layers = [createRaster(256, 256), createRaster(256, 256)];
    const scene: Stroke[] = [
      stroke({ tool: 'roller', size: 80, color: [40, 40, 60], points: line([0, 128], [256, 128]) }),
      stroke({
        tool: 'spray',
        layer: 1,
        seed: 1,
        cap: 'wide',
        points: line([30, 40], [220, 200], 30, 40),
      }),
      stroke({
        tool: 'marker',
        layer: 1,
        seed: 2,
        color: [255, 212, 0],
        size: 8,
        points: shapePoints('ellipse', { x: 60, y: 60 }, { x: 200, y: 200 }),
      }),
      stroke({
        tool: 'stencil',
        layer: 1,
        seed: 3,
        size: 90,
        stencil: { id: 'etoile', x: 140, y: 20, width: 90, height: 90 },
        points: line([150, 65], [220, 65], 10, 80),
      }),
      stroke({
        tool: 'spray',
        layer: 1,
        seed: 4,
        points: [
          { x: 60, y: 30, p: 1, t: 0 },
          { x: 60, y: 30, p: 1, t: 1200 },
        ],
      }),
      stroke({ tool: 'eraser', layer: 1, size: 10, points: line([0, 250], [256, 250]) }),
    ];
    renderStrokes(layers, scene);
    const flat = compositeLayers(
      createRaster(256, 256),
      layers.map((raster, i) => ({
        raster,
        opacity: 1,
        blend: i === 0 ? 'normal' : 'screen',
        visible: true,
      })),
    );
    expect(hashRaster(flat)).toMatchInlineSnapshot(`"256x256:ecd3d775"`);
  });
});
