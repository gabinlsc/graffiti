import { createRaster } from '@opengraffiti/brush-engine';
import { type GraffDetail, type Stroke, decodeStrokes } from '@opengraffiti/shared';
import { useEffect, useRef, useState } from 'react';
import { timelapseStrokes } from '../api/social';
import { errorMessage } from '../api/client';
import { EditorDocument, defaultLayers } from '../editor/document';

const SPEEDS = [1, 2, 4, 8, 16, 32] as const;
/** Pause minimale entre deux traits, en millisecondes de geste réel. */
const GAP_MS = 120;

/** Durée réelle d'un trait (son dernier point), plus une courte pause avant le suivant. */
function strokeDuration(stroke: Stroke): number {
  return (stroke.points.at(-1)?.t ?? 0) + GAP_MS;
}

/**
 * Relecture animée de la création d'un graff, trait par trait, au rythme réel du geste
 * accéléré de ×1 à ×32. Les traits sont rejoués avec le moteur de l'éditeur.
 */
export function TimelapsePlayer({ graff, onClose }: { graff: GraffDetail; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(8);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [run, setRun] = useState(0);
  const speedRef = useRef(speed);
  const playingRef = useRef(playing);

  useEffect(() => {
    speedRef.current = speed;
    playingRef.current = playing;
  });

  useEffect(() => {
    timelapseStrokes(graff.id).then(
      (bytes) => {
        setStrokes(decodeStrokes(bytes));
      },
      (e: unknown) => {
        setError(errorMessage(e));
      },
    );
  }, [graff.id]);

  useEffect(() => {
    if (strokes === null) return;
    const ctx = canvas.current?.getContext('2d');
    if (ctx === null || ctx === undefined) return;
    const layers = (graff.layers ?? defaultLayers()).map((l) => ({
      ...l,
      locked: false,
      visible: true,
    }));
    const doc = new EditorDocument(graff.canvasW, graff.canvasH, layers);
    const composite = createRaster(graff.canvasW, graff.canvasH);
    ctx.clearRect(0, 0, graff.canvasW, graff.canvasH);
    let next = 0;
    let budget = 0;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const elapsed = now - last;
      last = now;
      if (playingRef.current) budget += elapsed * speedRef.current;
      // Autant de traits que le temps écoulé en permet, sans dépasser 40 par image.
      for (let drawn = 0; next < strokes.length && drawn < 40; drawn++) {
        const stroke = strokes[next];
        if (stroke === undefined || budget < strokeDuration(stroke)) break;
        budget -= strokeDuration(stroke);
        const region = doc.addStroke(stroke);
        doc.composite(composite, region);
        ctx.putImageData(
          new ImageData(composite.data, graff.canvasW, graff.canvasH),
          0,
          0,
          region.x,
          region.y,
          region.width,
          region.height,
        );
        next++;
      }
      setIndex(next);
      if (next < strokes.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [strokes, graff, run]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Time-lapse"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/90 p-4"
    >
      <div className="flex w-full max-w-4xl items-center justify-between gap-2">
        <h2 className="font-tag text-2xl text-neon-cyan">
          Time-lapse — {graff.title ?? 'Sans titre'}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer le time-lapse"
          className="px-2 text-concrete-400 hover:text-neon-cyan"
        >
          ✕
        </button>
      </div>
      {error !== null && <p className="text-neon-magenta">{error}</p>}
      <canvas
        ref={canvas}
        width={graff.canvasW}
        height={graff.canvasH}
        className="max-h-[65dvh] max-w-full rounded-lg bg-concrete-700"
        role="img"
        aria-label={`Relecture de ${graff.title ?? 'ce graff'}`}
      />
      <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
        <button
          type="button"
          onClick={() => {
            setPlaying((p) => !p);
          }}
          className="rounded-lg border border-concrete-700 px-3 py-1.5 hover:border-neon-cyan"
        >
          {playing ? 'Pause' : 'Lecture'}
        </button>
        <button
          type="button"
          onClick={() => {
            setRun((r) => r + 1);
          }}
          className="rounded-lg border border-concrete-700 px-3 py-1.5 hover:border-neon-cyan"
        >
          Recommencer
        </button>
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={speed === s}
            onClick={() => {
              setSpeed(s);
            }}
            className="rounded-lg border border-concrete-700 px-2.5 py-1.5 hover:border-neon-cyan aria-pressed:border-neon-cyan aria-pressed:text-neon-cyan"
          >
            ×{s}
          </button>
        ))}
        <span className="text-concrete-400" aria-live="polite">
          {strokes === null ? 'Chargement…' : `${String(index)} / ${String(strokes.length)} traits`}
        </span>
      </div>
    </div>
  );
}
