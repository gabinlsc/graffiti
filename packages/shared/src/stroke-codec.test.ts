import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { StrokeCodecError, decodeStrokes, encodeStrokes, quantizeStroke } from './stroke-codec.js';
import { STROKE_LIMITS, type Stroke, hexToRgb, rgbToHex } from './strokes.js';

function stroke(overrides: Partial<Stroke> = {}): Stroke {
  return {
    tool: 'spray',
    layer: 2,
    seed: 0xdeadbeef,
    color: [255, 43, 214],
    size: 24.3,
    opacity: 0.8,
    cap: 'medium',
    tolerance: 32,
    stencil: null,
    points: Array.from({ length: 50 }, (_, i) => ({
      x: 100.13 + i * 3.71,
      y: 200.9 - i * 1.37,
      p: 0.5 + (i % 10) / 25,
      t: i * 16.6,
    })),
    ...overrides,
  };
}

describe('codec des traits', () => {
  it('restitue exactement les traits, à la quantification près', () => {
    const strokes = [
      stroke(),
      stroke({
        tool: 'stencil',
        stencil: { id: 'etoile', x: -12.3, y: 40.1, width: 300.6, height: 200.2 },
      }),
      stroke({ tool: 'fill', points: [{ x: 5, y: 7, p: 0.5, t: 0 }], tolerance: 255 }),
    ];
    const decoded = decodeStrokes(encodeStrokes(strokes));
    expect(decoded).toEqual(strokes.map(quantizeStroke));
  });

  it('borne l’erreur de quantification', () => {
    const original = stroke();
    const decoded = decodeStrokes(encodeStrokes([original]))[0];
    original.points.forEach((point, i) => {
      const back = decoded?.points[i];
      expect(Math.abs((back?.x ?? 0) - point.x)).toBeLessThanOrEqual(1 / 8);
      expect(Math.abs((back?.y ?? 0) - point.y)).toBeLessThanOrEqual(1 / 8);
      expect(Math.abs((back?.p ?? 0) - point.p)).toBeLessThanOrEqual(1 / 510);
      expect(Math.abs((back?.t ?? 0) - point.t)).toBeLessThanOrEqual(0.5);
    });
  });

  it('est idempotent : réencoder des traits décodés donne les mêmes octets', () => {
    const once = encodeStrokes([stroke(), stroke({ seed: 1 })]);
    expect(encodeStrokes(decodeStrokes(once))).toEqual(once);
  });

  it('est bien plus compact que le JSON', () => {
    const strokes = Array.from({ length: 20 }, (_, i) => stroke({ seed: i }));
    expect(encodeStrokes(strokes).length).toBeLessThan(JSON.stringify(strokes).length / 5);
  });

  it('garde un temps croissant même si la saisie recule', () => {
    const q = quantizeStroke(
      stroke({
        points: [
          { x: 0, y: 0, p: 0.5, t: 10 },
          { x: 1, y: 1, p: 0.5, t: 4 },
        ],
      }),
    );
    expect(q.points.map((p) => p.t)).toEqual([10, 10]);
  });

  it('gère les grands déplacements et les coordonnées négatives', () => {
    const big = stroke({
      points: [
        { x: -50, y: 4000, p: 1, t: 0 },
        { x: 4095.75, y: -3.25, p: 0, t: 60_000 },
      ],
    });
    expect(decodeStrokes(encodeStrokes([big]))[0]?.points).toEqual(big.points);
  });

  it('refuse des données malformées sans rien renvoyer de partiel', () => {
    expect(() => decodeStrokes(new Uint8Array([1, 2, 3]))).toThrow(StrokeCodecError);
    expect(() => decodeStrokes(deflateSync(new Uint8Array([0x4f, 0x47, 0x53, 0x32, 0])))).toThrow(
      /Format/,
    );
    const valid = encodeStrokes([stroke()]);
    const inflated = deflateSync(new Uint8Array([0x4f, 0x47, 0x53, 0x31, 3, 9]));
    expect(() => decodeStrokes(inflated)).toThrow(/tronquées|inconnu/);
    expect(valid.length).toBeGreaterThan(0);
  });

  it('refuse un calque hors limite ou des données en trop', () => {
    const tooHigh = encodeStrokes([stroke({ layer: STROKE_LIMITS.maxLayers })]);
    expect(() => decodeStrokes(tooHigh)).toThrow(/invalide/);
  });

  it('refuse les traits trop nombreux ou trop longs', () => {
    expect(() =>
      encodeStrokes(new Array<Stroke>(STROKE_LIMITS.maxStrokes + 1).fill(stroke())),
    ).toThrow(StrokeCodecError);
    const long = stroke({
      points: Array.from({ length: STROKE_LIMITS.maxPointsPerStroke + 1 }, (_, i) => ({
        x: i,
        y: 0,
        p: 0.5,
        t: i,
      })),
    });
    expect(() => decodeStrokes(encodeStrokes([long]))).toThrow(/trop long/);
  });
});

describe('robustesse du décodage', () => {
  /** Données brutes (avant compression) commençant par l'en-tête du format. */
  const raw = (...bytes: number[]) =>
    deflateSync(new Uint8Array([0x4f, 0x47, 0x53, 0x31, ...bytes]));

  it('refuse un outil inconnu', () => {
    expect(() => decodeStrokes(raw(1, 99, 0, 0, 0))).toThrow(/Outil ou embout inconnu/);
  });

  it('refuse un entier trop long', () => {
    expect(() => decodeStrokes(raw(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01))).toThrow(
      /trop long/,
    );
  });

  it('refuse un nombre de traits au-delà de la limite', () => {
    // 200 001 en varint.
    expect(() => decodeStrokes(raw(0xc1, 0x9a, 0x0c))).toThrow(/Trop de traits/);
  });

  it('refuse un identifiant de pochoir tronqué', () => {
    // Un trait pochoir dont l'identifiant annonce 50 octets absents.
    expect(() => decodeStrokes(raw(1, 6, 0, 0, 1, 1, 2, 3, 255, 8, 0, 1, 0, 0, 0, 50))).toThrow(
      /tronquées/,
    );
  });

  it('refuse d’encoder une coordonnée non numérique', () => {
    expect(() =>
      encodeStrokes([stroke({ points: [{ x: Number.NaN, y: 0, p: 0.5, t: 0 }] })]),
    ).toThrow(/Entier invalide/);
  });

  it('refuse des données en trop après le dernier trait', () => {
    expect(() => decodeStrokes(raw(0, 7))).toThrow(/en trop/);
  });
});

describe('couleurs', () => {
  it('convertit entre hexadécimal et RGB', () => {
    expect(hexToRgb('#ff2bd6')).toEqual([255, 43, 214]);
    expect(rgbToHex([34, 227, 240])).toBe('#22e3f0');
    expect(() => hexToRgb('rouge')).toThrow(RangeError);
    expect(hexToRgb('0e0e10')).toEqual([14, 14, 16]);
  });
});
