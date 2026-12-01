import { createRaster } from '@opengraffiti/brush-engine';
import { useEffect, useRef } from 'react';
import type { EditorDocument } from '../document';
import { useEditor } from '../store';

const WIDTH = 180;

/** Mini-carte de la toile avec la zone affichée ; un clic recentre la vue. */
export function MiniMap({
  doc,
  viewport,
}: {
  doc: EditorDocument;
  viewport: { width: number; height: number };
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const revision = useEditor((s) => s.revision);
  const zoom = useEditor((s) => s.zoom);
  const panX = useEditor((s) => s.panX);
  const panY = useEditor((s) => s.panY);
  const setView = useEditor((s) => s.setView);
  const scale = WIDTH / doc.width;
  const height = Math.max(1, Math.round(doc.height * scale));

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx === null || ctx === undefined) return;
    const full = doc.composite(createRaster(doc.width, doc.height));
    const bitmap = document.createElement('canvas');
    bitmap.width = doc.width;
    bitmap.height = doc.height;
    bitmap.getContext('2d')?.putImageData(new ImageData(full.data, doc.width, doc.height), 0, 0);
    ctx.clearRect(0, 0, WIDTH, height);
    ctx.fillStyle = '#3a3a3f';
    ctx.fillRect(0, 0, WIDTH, height);
    ctx.drawImage(bitmap, 0, 0, WIDTH, height);
  }, [doc, revision, height]);

  // Zone visible de la toile, en coordonnées de la mini-carte.
  const view = {
    left: (-panX / zoom) * scale,
    top: (-panY / zoom) * scale,
    width: (viewport.width / zoom) * scale,
    height: (viewport.height / zoom) * scale,
  };

  return (
    <div
      className="relative overflow-hidden rounded-lg border border-concrete-700 bg-concrete-900"
      style={{ width: WIDTH, height }}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const cx = (event.clientX - rect.left) / scale;
        const cy = (event.clientY - rect.top) / scale;
        setView(zoom, viewport.width / 2 - cx * zoom, viewport.height / 2 - cy * zoom);
      }}
      role="presentation"
    >
      <canvas
        ref={canvas}
        width={WIDTH}
        height={height}
        aria-label="Mini-carte de la toile"
        role="img"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute border border-neon-cyan"
        style={{ left: view.left, top: view.top, width: view.width, height: view.height }}
      />
    </div>
  );
}
