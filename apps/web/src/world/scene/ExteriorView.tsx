import { BUILDING_CONFIG, type Box, type ExteriorResponse } from '@opengraffiti/shared';
import { useEffect, useMemo } from 'react';
import { MeshStandardMaterial } from 'three';
import { mergeBoxes } from './geometry';
import { StructureMesh } from './StructureMesh';
import { WallMesh } from './WallMesh';

const LIT_WINDOW = new MeshStandardMaterial({
  color: '#3a2b14',
  emissive: '#ffb347',
  emissiveIntensity: 1.6,
});
const DARK_WINDOW = new MeshStandardMaterial({
  color: '#0f1720',
  emissive: '#0b1624',
  roughness: 0.2,
  metalness: 0.3,
});
const CORE = new MeshStandardMaterial({ color: '#111114', roughness: 1 });

/** Fenêtres éclairées : choix stable (même fenêtre allumée à chaque visite). */
function isLit(index: number): boolean {
  return ((index * 2_654_435_761) >>> 0) % 7 < 2;
}

/**
 * Le bâtiment vu de dehors : façades et toit (avec leurs graffs), fenêtres, et un noyau
 * sombre par niveau pour masquer l'intérieur, qui n'est pas chargé dans cette vue.
 */
export function ExteriorView({ exterior }: { exterior: ExteriorResponse }) {
  const { width, depth } = BUILDING_CONFIG.footprint;

  const { lit, dark } = useMemo(() => {
    const boxes = exterior.windows.flatMap((d, i) =>
      d.kind === 'window'
        ? [
            {
              lit: isLit(i),
              box: { center: d.center, size: d.size, material: 'concrete' as const } satisfies Box,
            },
          ]
        : [],
    );
    return {
      lit: mergeBoxes(boxes.filter((b) => b.lit).map((b) => b.box)),
      dark: mergeBoxes(boxes.filter((b) => !b.lit).map((b) => b.box)),
    };
  }, [exterior.windows]);
  useEffect(
    () => () => {
      lit?.dispose();
      dark?.dispose();
    },
    [lit, dark],
  );

  // Noyau : une boîte légèrement en retrait des façades, du sol au toit (le sous-sol est enterré).
  const roof = exterior.levels.at(-1)?.elevation ?? 0;

  return (
    <group>
      <mesh position={[0, roof / 2, 0]} material={CORE}>
        <boxGeometry args={[width - 0.5, roof, depth - 0.5]} />
      </mesh>
      {exterior.levels
        .filter((level) => level.elevation >= 0)
        .map((level) => (
          <mesh key={level.index} position={[0, level.elevation - 0.15, 0]} material={CORE}>
            <boxGeometry args={[width + 0.2, 0.3, depth + 0.2]} />
          </mesh>
        ))}
      {lit !== null && <mesh geometry={lit} material={LIT_WINDOW} />}
      {dark !== null && <mesh geometry={dark} material={DARK_WINDOW} />}
      <StructureMesh boxes={exterior.roofStructure} />
      {exterior.walls.map((wall) => (
        <WallMesh key={wall.code} wall={wall} highlighted={false} fixedLevel="medium" />
      ))}
    </group>
  );
}
