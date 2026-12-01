import {
  type Raster,
  type Region,
  cloneRaster,
  createRaster,
  renderStroke,
} from '@opengraffiti/brush-engine';
import { STROKE_LIMITS, type StrokePoint, type SurfaceType, rgbToHex } from '@opengraffiti/shared';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { surfaceDataUrl } from '../../world/surfacePainters';
import { type EditorDocument, strokeRegion } from '../document';
import { useEditor } from '../store';
import { type StrokeDraft, buildStroke, draftPoints, engineTool, newSeed } from './strokeFactory';
import { copyRegion, unionRegion } from './regions';

/** Une texture de surface couvre 2 m, soit 512 px de toile. */
const SURFACE_TILE_PX = 512;

interface Gesture {
  kind: 'paint' | 'pan' | 'pinch';
  pointerId: number;
}

interface PaintGesture extends Gesture {
  kind: 'paint';
  draft: StrokeDraft;
  slot: number;
  /** Calque tel qu'il était au début du trait : l'aperçu est toujours redessiné depuis lui. */
  base: Raster;
  previewRegion: Region | null;
  startTime: number;
}

interface PanGesture extends Gesture {
  kind: 'pan';
  startX: number;
  startY: number;
  panX: number;
  panY: number;
}

interface PinchGesture extends Gesture {
  kind: 'pinch';
  distance: number;
  midX: number;
  midY: number;
  zoom: number;
  panX: number;
  panY: number;
}

interface EditorCanvasProps {
  doc: EditorDocument;
  surface: SurfaceType;
  readOnly: boolean;
  onNotice: (message: string) => void;
  /** Appelé après chaque trait (sauvegarde, historique, mini-carte). */
  onStroke: () => void;
}

function pressureOf(event: PointerEvent): number {
  // Une souris n'a pas de pression : valeur médiane, comme un stylet appuyé normalement.
  return event.pointerType === 'mouse' || event.pressure === 0 ? 0.5 : event.pressure;
}

/**
 * Toile de l'éditeur : affichage du document sur la texture du mur, saisie des traits
 * (souris, stylet avec pression, doigt), et vue (zoom 10 % → 800 %, déplacement, pincement).
 */
export function EditorCanvas({ doc, surface, readOnly, onNotice, onStroke }: EditorCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const composite = useRef<Raster>(createRaster(doc.width, doc.height));
  const gesture = useRef<PaintGesture | PanGesture | PinchGesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const frame = useRef<number | null>(null);
  const spaceHeld = useRef(false);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [shapePreview, setShapePreview] = useState<StrokePoint[] | null>(null);

  const zoom = useEditor((s) => s.zoom);
  const panX = useEditor((s) => s.panX);
  const panY = useEditor((s) => s.panY);
  const tool = useEditor((s) => s.tool);
  const size = useEditor((s) => s.size);
  const stencilSize = useEditor((s) => s.stencilSize);
  const reference = useEditor((s) => s.reference);
  const revision = useEditor((s) => s.revision);
  const setView = useEditor((s) => s.setView);

  /** Recompose une zone (ou tout) et l'affiche. */
  const redraw = useCallback(
    (region?: Region) => {
      const ctx = canvas.current?.getContext('2d');
      if (ctx === null || ctx === undefined) return;
      const r = region ?? { x: 0, y: 0, width: doc.width, height: doc.height };
      if (r.width <= 0 || r.height <= 0) return;
      doc.composite(composite.current, r);
      const image = new ImageData(composite.current.data, doc.width, doc.height);
      ctx.putImageData(image, 0, 0, r.x, r.y, r.width, r.height);
    },
    [doc],
  );

  /** Vue ajustée : toute la toile visible, centrée. */
  const fit = useCallback(() => {
    const el = container.current;
    if (el === null) return;
    const z = Math.min(el.clientWidth / doc.width, el.clientHeight / doc.height) * 0.92;
    setView(z, (el.clientWidth - doc.width * z) / 2, (el.clientHeight - doc.height * z) / 2);
  }, [doc, setView]);

  useEffect(() => {
    composite.current = createRaster(doc.width, doc.height);
    redraw();
    fit();
  }, [doc, redraw, fit]);

  const fitToken = useEditor((s) => s.fitToken);
  useEffect(() => {
    if (fitToken > 0) fit();
  }, [fitToken, fit]);

  // Annuler, rétablir, changement de calque : tout redessiner.
  useEffect(() => {
    redraw();
  }, [revision, redraw]);

  const toCanvas = useCallback((clientX: number, clientY: number) => {
    const rect = container.current?.getBoundingClientRect();
    const { zoom: z, panX: px, panY: py } = useEditor.getState();
    return { x: (clientX - (rect?.left ?? 0) - px) / z, y: (clientY - (rect?.top ?? 0) - py) / z };
  }, []);

  /** Aperçu exact du trait en cours : calque restauré depuis son état initial, trait rejoué. */
  const renderPreview = useCallback(() => {
    frame.current = null;
    const g = gesture.current;
    if (g?.kind !== 'paint') return;
    const state = useEditor.getState();
    if (state.tool === 'shape') {
      setShapePreview(draftPoints(g.draft, state));
      return;
    }
    const stroke = buildStroke(g.draft, state);
    const region = strokeRegion(stroke, doc.width, doc.height);
    const dirty = unionRegion(g.previewRegion, region);
    const raster = doc.raster(g.slot);
    copyRegion(g.base, raster, dirty);
    renderStroke(raster, stroke);
    g.previewRegion = region;
    redraw(dirty);
  }, [doc, redraw]);

  const schedulePreview = useCallback(() => {
    frame.current ??= requestAnimationFrame(renderPreview);
  }, [renderPreview]);

  const cancelPaint = useCallback(
    (g: PaintGesture) => {
      if (g.previewRegion !== null) {
        copyRegion(g.base, doc.raster(g.slot), g.previewRegion);
        redraw(g.previewRegion);
      }
      setShapePreview(null);
    },
    [doc, redraw],
  );

  const finishPaint = useCallback(
    (g: PaintGesture, point: StrokePoint | null) => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      if (point !== null) g.draft.raw.push(point);
      const state = useEditor.getState();
      const stroke = buildStroke(g.draft, state);
      // Le calque revient à son état initial, puis le trait définitif est ajouté au document.
      if (g.previewRegion !== null) copyRegion(g.base, doc.raster(g.slot), g.previewRegion);
      setShapePreview(null);
      if (stroke.points.length === 0) return;
      try {
        const region = doc.addStroke(stroke);
        redraw(unionRegion(g.previewRegion, region));
        state.commitColor();
        onStroke();
      } catch (error) {
        redraw(g.previewRegion ?? undefined);
        onNotice(error instanceof Error ? error.message : 'Trait impossible.');
      }
    },
    [doc, redraw, onStroke, onNotice],
  );

  // Molette : zoom centré sur le curseur (l'écouteur doit être non passif pour bloquer le défilement).
  useEffect(() => {
    const el = container.current;
    if (el === null) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = event.clientX - rect.left;
      const cy = event.clientY - rect.top;
      const { zoom: z, panX: px, panY: py } = useEditor.getState();
      const next = Math.min(8, Math.max(0.1, z * Math.exp(-event.deltaY * 0.0015)));
      setView(next, cx - ((cx - px) * next) / z, cy - ((cy - py) * next) / z);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [setView]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code === 'Space') spaceHeld.current = true;
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space') spaceHeld.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const startPinch = (pointerId: number) => {
    const [a, b] = [...pointers.current.values()];
    if (a === undefined || b === undefined) return;
    const state = useEditor.getState();
    const rect = container.current?.getBoundingClientRect();
    gesture.current = {
      kind: 'pinch',
      pointerId,
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      midX: (a.x + b.x) / 2 - (rect?.left ?? 0),
      midY: (a.y + b.y) / 2 - (rect?.top ?? 0),
      zoom: state.zoom,
      panX: state.panX,
      panY: state.panY,
    };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const state = useEditor.getState();

    // Deux doigts : déplacement et zoom, en abandonnant le trait commencé.
    if (pointers.current.size === 2) {
      if (gesture.current?.kind === 'paint') cancelPaint(gesture.current);
      startPinch(event.pointerId);
      return;
    }
    if (spaceHeld.current || event.button === 1) {
      gesture.current = {
        kind: 'pan',
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        panX: state.panX,
        panY: state.panY,
      };
      return;
    }
    if (event.button !== 0 || readOnly) return;

    const at = toCanvas(event.clientX, event.clientY);
    // Pipette : outil dédié, ou touche Alt maintenue avec n'importe quel outil.
    if (state.tool === 'eyedropper' || event.altKey) {
      const color = doc.sampleColor(at.x, at.y, composite.current);
      if (color === null) onNotice('Rien à prélever ici : le mur est encore vierge.');
      else state.setColor(rgbToHex(color));
      return;
    }
    const meta = doc.layer(state.activeSlot);
    if (meta === undefined || meta.locked) {
      onNotice('Ce calque est verrouillé : déverrouille-le ou choisis-en un autre.');
      return;
    }
    if (!meta.visible) {
      onNotice('Ce calque est masqué : affiche-le pour peindre dessus.');
      return;
    }
    const engine = engineTool(state);
    if (engine === null) return;
    const point: StrokePoint = { x: at.x, y: at.y, p: pressureOf(event.nativeEvent), t: 0 };

    const draft: StrokeDraft = {
      tool: engine,
      seed: newSeed(),
      raw: [point],
      straight: event.shiftKey,
      stencilCenter: engine === 'stencil' ? at : null,
    };
    if (engine === 'fill') {
      gesture.current = null;
      finishPaint(
        {
          kind: 'paint',
          pointerId: event.pointerId,
          draft,
          slot: state.activeSlot,
          base: doc.raster(state.activeSlot),
          previewRegion: null,
          startTime: event.timeStamp,
        },
        null,
      );
      return;
    }
    gesture.current = {
      kind: 'paint',
      pointerId: event.pointerId,
      draft,
      slot: state.activeSlot,
      base: cloneRaster(doc.raster(state.activeSlot)),
      previewRegion: null,
      startTime: event.timeStamp,
    };
    schedulePreview();
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') {
      const rect = event.currentTarget.getBoundingClientRect();
      setCursor({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    }
    if (pointers.current.has(event.pointerId)) {
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const g = gesture.current;
    if (g === null) return;
    if (g.kind === 'pan' && g.pointerId === event.pointerId) {
      setView(
        useEditor.getState().zoom,
        g.panX + event.clientX - g.startX,
        g.panY + event.clientY - g.startY,
      );
      return;
    }
    if (g.kind === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      if (a === undefined || b === undefined) return;
      const rect = container.current?.getBoundingClientRect();
      const midX = (a.x + b.x) / 2 - (rect?.left ?? 0);
      const midY = (a.y + b.y) / 2 - (rect?.top ?? 0);
      const next = Math.min(
        8,
        Math.max(0.1, g.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / g.distance)),
      );
      const scale = next / g.zoom;
      setView(next, midX - (g.midX - g.panX) * scale, midY - (g.midY - g.panY) * scale);
      return;
    }
    if (g.kind !== 'paint' || g.pointerId !== event.pointerId) return;
    // Les événements fusionnés par le navigateur sont tous gardés : tracé fidèle au stylet.
    const native = event.nativeEvent;
    const coalesced = 'getCoalescedEvents' in native ? native.getCoalescedEvents() : [];
    for (const e of coalesced.length > 0 ? coalesced : [native]) {
      if (g.draft.raw.length >= STROKE_LIMITS.maxPointsPerStroke - 1) break;
      const at = toCanvas(e.clientX, e.clientY);
      g.draft.raw.push({
        x: at.x,
        y: at.y,
        p: pressureOf(e),
        t: Math.max(0, e.timeStamp - g.startTime),
      });
    }
    schedulePreview();
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (g === null) return;
    if (g.kind === 'pinch') {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    if (g.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (g.kind !== 'paint') return;
    const at = toCanvas(event.clientX, event.clientY);
    // Le point de relâchement porte l'heure réelle : rester immobile avant de lever fait couler.
    finishPaint(g, {
      x: at.x,
      y: at.y,
      p: pressureOf(event.nativeEvent),
      t: Math.max(0, event.timeStamp - g.startTime),
    });
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (g?.kind === 'paint') cancelPaint(g);
    gesture.current = null;
  };

  const texture = surfaceDataUrl(surface);
  const tileSize = `${String(SURFACE_TILE_PX)}px ${String(SURFACE_TILE_PX)}px`;
  const brushPx = (tool === 'stencil' ? stencilSize : size) * zoom;
  const showBrush = cursor !== null && !readOnly && tool !== 'eyedropper' && tool !== 'fill';

  return (
    <div
      ref={container}
      className="relative h-full w-full touch-none overflow-hidden bg-concrete-950"
      style={{ cursor: readOnly ? 'default' : tool === 'eyedropper' ? 'copy' : 'crosshair' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={() => {
        setCursor(null);
      }}
    >
      <div
        className="absolute left-0 top-0 origin-top-left shadow-2xl"
        style={{
          width: doc.width,
          height: doc.height,
          transform: `translate(${String(panX)}px, ${String(panY)}px) scale(${String(zoom)})`,
          backgroundImage: `url(${texture})`,
          backgroundSize: tileSize,
        }}
      >
        <canvas
          ref={canvas}
          width={doc.width}
          height={doc.height}
          className="absolute inset-0 h-full w-full"
          style={{ imageRendering: zoom >= 2 ? 'pixelated' : 'auto' }}
          aria-label="Toile du mur"
          role="img"
        />
        {/* Le support transparaît légèrement à travers les aplats. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 mix-blend-multiply"
          style={{ backgroundImage: `url(${texture})`, backgroundSize: tileSize, opacity: 0.22 }}
        />
        {reference !== null && (
          <img
            src={reference.url}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            style={{ opacity: reference.opacity }}
          />
        )}
        {shapePreview !== null && shapePreview.length > 1 && (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox={`0 0 ${String(doc.width)} ${String(doc.height)}`}
          >
            <polyline
              points={shapePreview.map((p) => `${String(p.x)},${String(p.y)}`).join(' ')}
              fill="none"
              stroke={useEditor.getState().color}
              strokeWidth={Math.max(1, size)}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.7}
            />
          </svg>
        )}
      </div>
      {showBrush && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute border border-white/80 mix-blend-difference ${tool === 'stencil' ? 'border-dashed' : 'rounded-full'}`}
          style={{
            left: cursor.x - brushPx / 2,
            top: cursor.y - brushPx / 2,
            width: brushPx,
            height: brushPx,
          }}
        />
      )}
    </div>
  );
}
