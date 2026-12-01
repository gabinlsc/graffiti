import { BUILDING_CONFIG, type BuildingResponse, type FloorResponse } from '@opengraffiti/shared';
import { useQueries } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';
import { type Group, MeshStandardMaterial } from 'three';
import { floorQuery } from '../../api/building';
import { usePresenceReporter } from '../../realtime/presence';
import { useFloorRealtime } from '../../realtime/useFloorRealtime';
import { type Collider, collidersFromStructure } from '../physics/collision';
import type { WalkSurface } from '../physics/ground';
import { detailedFloors } from '../physics/lod';
import { type PlayerPose, useWorld } from '../store';
import { Avatars } from './Avatars';
import { Effects } from './Effects';
import { NightEnvironment } from './Environment';
import { FloorView } from './FloorView';
import { PlayerControls } from './PlayerControls';
import { WallPicker } from './WallPicker';

const SHELL = new MeshStandardMaterial({ color: '#141416', roughness: 1 });

/** Surfaces praticables d'un étage : les dalles (volumes plats) et les volées d'escalier. */
function walkSurfaces(floor: FloorResponse): WalkSurface[] {
  const slabs: WalkSurface[] = floor.structure
    .filter((box) => box.size.y < 0.5)
    .map((box) => ({
      kind: 'slab',
      y: box.center.y + box.size.y / 2,
      bounds: {
        minX: box.center.x - box.size.x / 2,
        maxX: box.center.x + box.size.x / 2,
        minZ: box.center.z - box.size.z / 2,
        maxZ: box.center.z + box.size.z / 2,
      },
      hole: null,
    }));
  const ramps: WalkSurface[] = floor.decor.flatMap((d) =>
    d.kind === 'stairs'
      ? [{ kind: 'ramp' as const, bounds: d.bounds, baseY: d.baseY, rise: d.rise }]
      : [],
  );
  return [...slabs, ...ramps];
}

interface InteriorSceneProps {
  building: BuildingResponse;
  spawn: PlayerPose;
}

/**
 * Intérieur du bâtiment : l'étage courant et ses voisins en détail, les autres réduits à
 * une boîte sombre (aperçue par les fenêtres et la cage d'escalier).
 */
export function InteriorScene({ building, spawn }: InteriorSceneProps) {
  const current = useWorld((state) => state.floor);
  const hovered = useWorld((state) => state.hovered);
  const selectedCode = useWorld((state) => state.selectedCode);
  const settings = useWorld((state) => state.settings);
  const targets = useRef<Group>(null);

  const indexes = useMemo(() => building.floors.map((f) => f.index), [building.floors]);
  const detailed = detailedFloors(current, indexes);
  useFloorRealtime(detailed);
  usePresenceReporter(!settings.discreet);
  // `combine` renvoie le même tableau tant qu'aucun étage ne change : les collisions
  // et surfaces ne sont recalculées qu'au chargement ou au déchargement d'un étage.
  const floors = useQueries({
    queries: detailed.map((index) => floorQuery(index)),
    combine: (results) => results.flatMap((r) => (r.data === undefined ? [] : [r.data])),
  });
  const colliders = useMemo<Collider[]>(
    () => floors.flatMap((f) => collidersFromStructure(f.structure)),
    [floors],
  );
  const surfaces = useMemo<WalkSurface[]>(() => floors.flatMap(walkSurfaces), [floors]);

  const { width, depth } = BUILDING_CONFIG.footprint;
  const highlighted = hovered?.code ?? selectedCode;

  return (
    <>
      <NightEnvironment fogNear={10} fogFar={70} ambient={0.5} />
      <group ref={targets}>
        {floors.map((floor) => (
          <FloorView
            key={floor.index}
            floor={floor}
            primary={floor.index === current}
            highlightedCode={highlighted}
          />
        ))}
      </group>
      {building.floors
        .filter((f) => !detailed.includes(f.index) && f.elevation >= 0)
        .map((f) => (
          <mesh
            key={f.index}
            position={[0, f.elevation + building.floorHeight / 2, 0]}
            material={SHELL}
          >
            <boxGeometry args={[width, building.floorHeight - 0.02, depth]} />
          </mesh>
        ))}
      <Avatars floors={detailed} />
      <PlayerControls spawn={spawn} colliders={colliders} surfaces={surfaces} floors={indexes} />
      <WallPicker targets={targets} />
      {settings.effects && <Effects grain={!settings.reducedMotion} />}
    </>
  );
}
