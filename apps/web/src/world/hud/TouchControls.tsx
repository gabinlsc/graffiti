import { type PointerEvent, useRef, useState } from 'react';
import { touchInput } from '../physics/touch';

const RADIUS = 48;

/**
 * Commandes tactiles : joystick virtuel à gauche pour avancer, glisser à droite pour regarder.
 * Affichées uniquement sur écran tactile.
 */
export function TouchControls() {
  const origin = useRef<{ x: number; y: number } | null>(null);
  const lastLook = useRef<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const onStickDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    origin.current = { x: event.clientX, y: event.clientY };
  };
  const onStickMove = (event: PointerEvent<HTMLDivElement>) => {
    if (origin.current === null) return;
    let dx = event.clientX - origin.current.x;
    let dy = event.clientY - origin.current.y;
    const length = Math.hypot(dx, dy);
    if (length > RADIUS) {
      dx = (dx / length) * RADIUS;
      dy = (dy / length) * RADIUS;
    }
    setKnob({ x: dx, y: dy });
    touchInput.move.x = dx / RADIUS;
    touchInput.move.y = -dy / RADIUS;
  };
  const onStickUp = () => {
    origin.current = null;
    setKnob({ x: 0, y: 0 });
    touchInput.move.x = 0;
    touchInput.move.y = 0;
  };

  const onLookDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    lastLook.current = { x: event.clientX, y: event.clientY };
  };
  const onLookMove = (event: PointerEvent<HTMLDivElement>) => {
    if (lastLook.current === null) return;
    touchInput.look.x += event.clientX - lastLook.current.x;
    touchInput.look.y += event.clientY - lastLook.current.y;
    lastLook.current = { x: event.clientX, y: event.clientY };
  };
  const onLookUp = () => {
    lastLook.current = null;
  };

  return (
    <div className="pointer-events-none absolute inset-0 hidden pointer-coarse:block">
      <div
        aria-hidden="true"
        className="pointer-events-auto absolute right-0 top-16 bottom-0 w-1/2 touch-none"
        onPointerDown={onLookDown}
        onPointerMove={onLookMove}
        onPointerUp={onLookUp}
        onPointerCancel={onLookUp}
      />
      <div
        role="application"
        aria-label="Joystick de déplacement"
        className="pointer-events-auto absolute bottom-8 left-8 size-32 touch-none rounded-full border border-concrete-100/30 bg-concrete-950/40"
        onPointerDown={onStickDown}
        onPointerMove={onStickMove}
        onPointerUp={onStickUp}
        onPointerCancel={onStickUp}
      >
        <div
          className="absolute left-1/2 top-1/2 size-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon-cyan/60"
          style={{
            transform: `translate(calc(-50% + ${String(knob.x)}px), calc(-50% + ${String(knob.y)}px))`,
          }}
        />
      </div>
    </div>
  );
}
