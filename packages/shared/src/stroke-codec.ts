import { deflateSync, inflateSync } from 'fflate';
import {
  CAPS,
  STROKE_LIMITS,
  type Stroke,
  type StrokePoint,
  TOOLS,
  strokeSchema,
} from './strokes.js';

/**
 * Format binaire compact des traits (pas de JSON verbeux) :
 *
 *   « OGS1 », nombre de traits (varint), puis pour chaque trait :
 *   outil, calque, embout, drapeaux (1 octet chacun), couleur RGB + opacité (4 octets),
 *   taille en quarts de pixel (varint), tolérance (1 octet), graine (4 octets),
 *   pochoir éventuel (identifiant UTF-8 et rectangle en quarts de pixel),
 *   nombre de points (varint), puis chaque point :
 *   dx, dy en quarts de pixel (varint zigzag, delta par rapport au point précédent),
 *   pression (1 octet), dt en millisecondes (varint).
 *
 * L'ensemble est compressé en deflate. Le décodage est l'inverse exact : seule la
 * quantification (quart de pixel, pression sur 255 niveaux, milliseconde) perd de
 * l'information, et `quantizeStroke` l'applique dès la saisie pour que l'aperçu local
 * soit identique au re-rendu du serveur.
 */

const MAGIC = [0x4f, 0x47, 0x53, 0x31]; // « OGS1 »
const Q = STROKE_LIMITS.coordinateSteps;

export class StrokeCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StrokeCodecError';
  }
}

const quantCoord = (v: number) => Math.round(v * Q) / Q;
const quantUnit = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255) / 255;

/** Applique au trait exactement la perte de précision du format binaire. */
export function quantizeStroke(stroke: Stroke): Stroke {
  let lastT = 0;
  return {
    ...stroke,
    color: [stroke.color[0], stroke.color[1], stroke.color[2]],
    size: Math.max(1 / Q, quantCoord(stroke.size)),
    opacity: quantUnit(stroke.opacity),
    tolerance: Math.round(Math.min(255, Math.max(0, stroke.tolerance))),
    seed: stroke.seed >>> 0,
    stencil:
      stroke.stencil === null
        ? null
        : {
            id: stroke.stencil.id,
            x: quantCoord(stroke.stencil.x),
            y: quantCoord(stroke.stencil.y),
            width: Math.max(1 / Q, quantCoord(stroke.stencil.width)),
            height: Math.max(1 / Q, quantCoord(stroke.stencil.height)),
          },
    points: stroke.points.map((point) => {
      // Le temps est croissant : un dt négatif deviendrait 0 au décodage.
      lastT = Math.max(lastT, Math.round(point.t));
      return { x: quantCoord(point.x), y: quantCoord(point.y), p: quantUnit(point.p), t: lastT };
    }),
  };
}

class Writer {
  private buffer = new Uint8Array(1024);
  private length = 0;

  private ensure(extra: number): void {
    if (this.length + extra <= this.buffer.length) return;
    let size = this.buffer.length * 2;
    while (size < this.length + extra) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buffer.subarray(0, this.length));
    this.buffer = next;
  }

  byte(value: number): void {
    this.ensure(1);
    this.buffer[this.length++] = value & 0xff;
  }

  uint32(value: number): void {
    for (let i = 0; i < 4; i++) this.byte((value >>> (8 * i)) & 0xff);
  }

  varint(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new StrokeCodecError(`Entier invalide : ${value}`);
    let v = value;
    while (v >= 0x80) {
      this.byte((v % 0x80) | 0x80);
      v = Math.floor(v / 0x80);
    }
    this.byte(v);
  }

  /** Zigzag : petits entiers signés → petits entiers positifs. */
  svarint(value: number): void {
    this.varint(value >= 0 ? value * 2 : -value * 2 - 1);
  }

  bytes(data: Uint8Array): void {
    this.ensure(data.length);
    this.buffer.set(data, this.length);
    this.length += data.length;
  }

  result(): Uint8Array {
    return this.buffer.subarray(0, this.length);
  }
}

class Reader {
  private offset = 0;

  constructor(private readonly data: Uint8Array) {}

  byte(): number {
    const value = this.data[this.offset];
    if (value === undefined) throw new StrokeCodecError('Données de traits tronquées.');
    this.offset++;
    return value;
  }

  uint32(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) value += this.byte() * 2 ** (8 * i);
    return value;
  }

  varint(): number {
    let value = 0;
    let factor = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.byte();
      value += (b & 0x7f) * factor;
      if ((b & 0x80) === 0) return value;
      factor *= 0x80;
    }
    throw new StrokeCodecError('Entier trop long dans les données de traits.');
  }

  svarint(): number {
    const v = this.varint();
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
  }

  bytes(length: number): Uint8Array {
    if (this.offset + length > this.data.length)
      throw new StrokeCodecError('Données de traits tronquées.');
    const slice = this.data.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  done(): boolean {
    return this.offset === this.data.length;
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function writeStroke(w: Writer, raw: Stroke): void {
  const stroke = quantizeStroke(raw);
  w.byte(TOOLS.indexOf(stroke.tool));
  w.byte(stroke.layer);
  w.byte(CAPS.indexOf(stroke.cap));
  w.byte(stroke.stencil === null ? 0 : 1);
  for (const c of stroke.color) w.byte(c);
  w.byte(Math.round(stroke.opacity * 255));
  w.varint(Math.round(stroke.size * Q));
  w.byte(stroke.tolerance);
  w.uint32(stroke.seed);
  if (stroke.stencil !== null) {
    const id = encoder.encode(stroke.stencil.id);
    w.varint(id.length);
    w.bytes(id);
    w.svarint(Math.round(stroke.stencil.x * Q));
    w.svarint(Math.round(stroke.stencil.y * Q));
    w.varint(Math.round(stroke.stencil.width * Q));
    w.varint(Math.round(stroke.stencil.height * Q));
  }
  w.varint(stroke.points.length);
  let px = 0;
  let py = 0;
  let pt = 0;
  for (const point of stroke.points) {
    const qx = Math.round(point.x * Q);
    const qy = Math.round(point.y * Q);
    w.svarint(qx - px);
    w.svarint(qy - py);
    w.byte(Math.round(point.p * 255));
    w.varint(point.t - pt);
    px = qx;
    py = qy;
    pt = point.t;
  }
}

function readStroke(r: Reader): Stroke {
  const tool = TOOLS[r.byte()];
  const layer = r.byte();
  const cap = CAPS[r.byte()];
  const flags = r.byte();
  if (tool === undefined || cap === undefined)
    throw new StrokeCodecError('Outil ou embout inconnu.');
  const color: [number, number, number] = [r.byte(), r.byte(), r.byte()];
  const opacity = r.byte() / 255;
  const size = r.varint() / Q;
  const tolerance = r.byte();
  const seed = r.uint32();
  let stencil: Stroke['stencil'] = null;
  if ((flags & 1) === 1) {
    const id = decoder.decode(r.bytes(r.varint()));
    stencil = {
      id,
      x: r.svarint() / Q,
      y: r.svarint() / Q,
      width: r.varint() / Q,
      height: r.varint() / Q,
    };
  }
  const count = r.varint();
  if (count > STROKE_LIMITS.maxPointsPerStroke) {
    throw new StrokeCodecError(
      `Trait trop long (${String(count)} points, ${String(STROKE_LIMITS.maxPointsPerStroke)} au plus).`,
    );
  }
  const points: StrokePoint[] = [];
  let qx = 0;
  let qy = 0;
  let t = 0;
  for (let i = 0; i < count; i++) {
    qx += r.svarint();
    qy += r.svarint();
    const p = r.byte() / 255;
    t += r.varint();
    points.push({ x: qx / Q, y: qy / Q, p, t });
  }
  return { tool, layer, cap, color, opacity, size, tolerance, seed, stencil, points };
}

/** Encode une liste de traits au format binaire compressé. */
export function encodeStrokes(strokes: readonly Stroke[]): Uint8Array {
  if (strokes.length > STROKE_LIMITS.maxStrokes) {
    throw new StrokeCodecError(`Trop de traits (${String(STROKE_LIMITS.maxStrokes)} au plus).`);
  }
  const w = new Writer();
  w.bytes(new Uint8Array(MAGIC));
  w.varint(strokes.length);
  for (const stroke of strokes) writeStroke(w, stroke);
  return deflateSync(w.result(), { level: 6 });
}

/**
 * Décode et valide des traits reçus. Toute donnée malformée, tronquée ou hors limites
 * lève une StrokeCodecError : rien de partiel n'est jamais renvoyé.
 */
export function decodeStrokes(data: Uint8Array): Stroke[] {
  let raw: Uint8Array;
  try {
    raw = inflateSync(data);
  } catch {
    throw new StrokeCodecError('Données de traits illisibles (compression invalide).');
  }
  const r = new Reader(raw);
  for (const expected of MAGIC) {
    if (r.byte() !== expected) throw new StrokeCodecError('Format de traits inconnu.');
  }
  const count = r.varint();
  if (count > STROKE_LIMITS.maxStrokes) {
    throw new StrokeCodecError(`Trop de traits (${String(STROKE_LIMITS.maxStrokes)} au plus).`);
  }
  const strokes: Stroke[] = [];
  for (let i = 0; i < count; i++) {
    const stroke = readStroke(r);
    const valid = strokeSchema.safeParse(stroke);
    if (!valid.success) {
      throw new StrokeCodecError(
        `Trait ${String(i)} invalide : ${valid.error.issues[0]?.message ?? 'inconnu'}.`,
      );
    }
    strokes.push(stroke);
  }
  if (!r.done()) throw new StrokeCodecError('Données en trop après le dernier trait.');
  return strokes;
}
