import { Edges } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import type { FloorWall } from '@opengraffiti/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { type TextureLevel, textureLevel } from '../physics/lod';
import { wallPlane } from './geometry';
import { surfaceMaterial } from './surfaces';
import { useGraffTexture } from './useGraffTexture';

/** Petit décalage devant le volume du mur, pour éviter le scintillement entre les deux surfaces. */
const OFFSET = 0.006;
const COVERED = new MeshStandardMaterial({ color: '#6f6f72', roughness: 1 });
const worldPosition = new Vector3();
/** La peinture, juste devant la surface du mur. */
const GRAFF_OFFSET = 0.004;
/** Les contours ne doivent pas intercepter le survol. */
const noRaycast = () => null;

interface WallMeshProps {
  wall: FloorWall;
  highlighted: boolean;
  /** Distance fixe pour la vue extérieure (pas de suivi de caméra). */
  fixedLevel?: TextureLevel;
}

/**
 * Mur peignable : un mesh individuel (pour le survol), qui partage le matériau de sa surface.
 * Un mur publié affiche la texture de son graff, au niveau de détail adapté à la distance.
 */
export function WallMesh({ wall, highlighted, fixedLevel }: WallMeshProps) {
  const mesh = useRef<Mesh>(null);
  const geometry = useMemo(() => wallPlane(wall.widthM, wall.heightM), [wall.widthM, wall.heightM]);
  useEffect(
    () => () => {
      geometry.dispose();
    },
    [geometry],
  );

  const textures = wall.currentVersion?.textures ?? null;
  const [level, setLevel] = useState<TextureLevel>(fixedLevel ?? 'thumb');
  const elapsed = useRef(0);

  // Réévalue le niveau de détail deux fois par seconde seulement.
  useFrame(({ camera }, delta) => {
    if (fixedLevel !== undefined || textures === null || mesh.current === null) return;
    elapsed.current += delta;
    if (elapsed.current < 0.5) return;
    elapsed.current = 0;
    mesh.current.getWorldPosition(worldPosition);
    const next = textureLevel(camera.position.distanceTo(worldPosition));
    if (next !== level) setLevel(next);
  });

  const graff = useGraffTexture(textures === null ? null : textures[level]);
  // Le graff est transparent hors de la peinture : il se pose sur la surface du mur.
  const graffMaterial = useMemo(
    () =>
      graff === null
        ? null
        : new MeshStandardMaterial({
            map: graff,
            roughness: 0.9,
            transparent: true,
            alphaTest: 0.01,
          }),
    [graff],
  );
  useEffect(() => () => graffMaterial?.dispose(), [graffMaterial]);

  const material =
    wall.currentVersion?.hidden === true
      ? COVERED
      : (graffMaterial ?? surfaceMaterial(wall.surface));

  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      position={[
        wall.position.x + Math.sin(wall.yaw) * OFFSET,
        wall.position.y,
        wall.position.z + Math.cos(wall.yaw) * OFFSET,
      ]}
      rotation={[0, wall.yaw, 0]}
      userData={{ kind: 'wall', wall }}
    >
      {graffMaterial !== null && wall.currentVersion?.hidden !== true && (
        <mesh
          geometry={geometry}
          material={graffMaterial}
          position={[0, 0, GRAFF_OFFSET]}
          raycast={noRaycast}
        />
      )}
      {highlighted && <Edges color="#22e3f0" lineWidth={2} raycast={noRaycast} />}
      {!highlighted && wall.status === 'in_progress' && (
        <Edges color="#ff2bd6" raycast={noRaycast} />
      )}
    </mesh>
  );
}
