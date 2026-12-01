import type { BuildingResponse } from '@opengraffiti/shared';
import { Canvas } from '@react-three/fiber';
import { Suspense } from 'react';
import { ExteriorScene } from './scene/ExteriorScene';
import { InteriorScene } from './scene/InteriorScene';
import type { PlayerPose } from './store';

export type WorldCanvasProps =
  { mode: 'exterior' } | { mode: 'interior'; building: BuildingResponse; spawn: PlayerPose };

/**
 * Canvas WebGL. Chargé à la demande (import dynamique) : Three.js n'alourdit pas
 * le premier chargement des pages qui n'en ont pas besoin.
 */
export default function WorldCanvas(props: WorldCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.75]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={
        props.mode === 'exterior'
          ? { position: [70, 32, 70], fov: 45, near: 0.5, far: 600 }
          : { fov: 70, near: 0.05, far: 300 }
      }
      className="!absolute inset-0"
      aria-label={
        props.mode === 'exterior'
          ? 'Vue extérieure du bâtiment'
          : 'Vue 3D de l’intérieur du bâtiment'
      }
    >
      <Suspense fallback={null}>
        {props.mode === 'exterior' ? (
          <ExteriorScene />
        ) : (
          <InteriorScene building={props.building} spawn={props.spawn} />
        )}
      </Suspense>
    </Canvas>
  );
}
