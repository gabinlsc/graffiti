import { useFrame, useThree } from '@react-three/fiber';
import type { FloorWall } from '@opengraffiti/shared';
import { type RefObject, useEffect, useRef } from 'react';
import { type Group, Raycaster, Vector2 } from 'three';
import { useWorld } from '../store';

const CENTER = new Vector2(0, 0);
/** Au-delà, un mur n'est plus « à portée » pour l'étiquette et le clic. */
const MAX_DISTANCE = 25;

/**
 * Survol des murs : rayon depuis le centre de l'écran (souris verrouillée) ou depuis le
 * curseur. Le décor plein est aussi testé, pour ne jamais désigner un mur caché derrière
 * une cloison. Le clic sélectionne le mur survolé, sinon verrouille la souris.
 */
export function WallPicker({ targets }: { targets: RefObject<Group | null> }) {
  const { camera, gl, pointer } = useThree();
  const raycaster = useRef(new Raycaster());
  const elapsed = useRef(0);
  const setHovered = useWorld((state) => state.setHovered);
  const select = useWorld((state) => state.select);

  useEffect(() => {
    raycaster.current.far = MAX_DISTANCE;
    const canvas = gl.domElement;
    const onClick = () => {
      const { hovered, pointerLocked } = useWorld.getState();
      if (hovered !== null) {
        select(hovered.code);
        if (pointerLocked) document.exitPointerLock();
        return;
      }
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      if (!pointerLocked && !coarse) void canvas.requestPointerLock();
    };
    canvas.addEventListener('click', onClick);
    return () => {
      canvas.removeEventListener('click', onClick);
    };
  }, [gl, select]);

  useFrame((_, delta) => {
    elapsed.current += delta;
    if (elapsed.current < 0.08 || targets.current === null) return;
    elapsed.current = 0;
    const locked = useWorld.getState().pointerLocked;
    raycaster.current.setFromCamera(locked ? CENTER : pointer, camera);
    const hit = raycaster.current.intersectObject(targets.current, true)[0];
    const data = hit?.object.userData as { kind?: string; wall?: FloorWall } | undefined;
    setHovered(data?.kind === 'wall' && data.wall !== undefined ? data.wall : null);
  });

  return null;
}
