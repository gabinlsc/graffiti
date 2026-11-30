import type { Decor, FloorResponse } from '@opengraffiti/shared';
import { useEffect, useMemo } from 'react';
import { MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { mergeBoxes, stairBoxes } from './geometry';
import { StructureMesh } from './StructureMesh';
import { structureMaterial } from './surfaces';
import { WallMesh } from './WallMesh';

const GLASS = new MeshStandardMaterial({
  color: '#1b2a3a',
  emissive: '#0d1a2b',
  transparent: true,
  opacity: 0.45,
  roughness: 0.1,
  metalness: 0.2,
});
const NEON = new MeshBasicMaterial({ color: '#d9fbff' });
const WORK_LAMP = new MeshBasicMaterial({ color: '#ffd400' });
const ELEVATOR = new MeshStandardMaterial({ color: '#5b6166', metalness: 0.6, roughness: 0.45 });

/** Lumières réelles limitées à l'étage courant : les autres n'ont que leur émissif. */
const MAX_POINT_LIGHTS = 14;

interface FloorViewProps {
  floor: FloorResponse;
  /** Étage où se trouve le joueur : lumières dynamiques activées. */
  primary: boolean;
  highlightedCode: string | null;
}

export function FloorView({ floor, primary, highlightedCode }: FloorViewProps) {
  const stairs = useMemo(
    () => floor.decor.filter((d): d is Extract<Decor, { kind: 'stairs' }> => d.kind === 'stairs'),
    [floor.decor],
  );
  const steps = useMemo(() => mergeBoxes(stairs.flatMap(stairBoxes)), [stairs]);
  const windows = useMemo(
    () =>
      mergeBoxes(
        floor.decor.flatMap((d) =>
          d.kind === 'window'
            ? [{ center: d.center, size: d.size, material: 'concrete' as const }]
            : [],
        ),
      ),
    [floor.decor],
  );
  useEffect(
    () => () => {
      steps?.dispose();
      windows?.dispose();
    },
    [steps, windows],
  );

  const lights = floor.decor.filter(
    (d): d is Extract<Decor, { kind: 'light' }> => d.kind === 'light',
  );
  const elevators = floor.decor.filter(
    (d): d is Extract<Decor, { kind: 'elevator_door' }> => d.kind === 'elevator_door',
  );

  return (
    <group>
      <StructureMesh boxes={floor.structure} />
      {steps !== null && (
        <mesh
          geometry={steps}
          material={structureMaterial('concrete')}
          userData={{ kind: 'structure' }}
        />
      )}
      {windows !== null && <mesh geometry={windows} material={GLASS} />}

      {floor.walls.map((wall) => (
        <WallMesh key={wall.code} wall={wall} highlighted={wall.code === highlightedCode} />
      ))}

      {elevators.map((door) => (
        <mesh
          key={`${String(door.center.x)}:${String(door.center.z)}`}
          position={[
            door.center.x + Math.sin(door.yaw) * 0.01,
            door.center.y,
            door.center.z + Math.cos(door.yaw) * 0.01,
          ]}
          rotation={[0, door.yaw, 0]}
          material={ELEVATOR}
        >
          <planeGeometry args={[door.width, door.height]} />
        </mesh>
      ))}

      {lights.map((light, i) => {
        const { x, y, z } = light.position;
        const neon = light.style === 'neon';
        return (
          <group key={`${String(x)}:${String(y)}:${String(z)}`} position={[x, y, z]}>
            <mesh material={neon ? NEON : WORK_LAMP}>
              <boxGeometry args={neon ? [1.2, 0.05, 0.08] : [0.25, 0.3, 0.25]} />
            </mesh>
            {primary && i < MAX_POINT_LIGHTS && (
              <pointLight
                color={neon ? '#cfefff' : '#ffc860'}
                intensity={neon ? 6 : 4}
                distance={neon ? 9 : 7}
                decay={1.6}
                position={[0, neon ? -0.3 : 0.4, 0]}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}
