import type { Box } from '@opengraffiti/shared';
import { useEffect, useMemo } from 'react';
import { groupByMaterial, mergeBoxes } from './geometry';
import { structureMaterial } from './surfaces';

/** Décor plein d'un étage : une géométrie fusionnée par matériau, libérée au démontage. */
export function StructureMesh({ boxes }: { boxes: readonly Box[] }) {
  const parts = useMemo(
    () =>
      [...groupByMaterial(boxes)].flatMap(([material, list]) => {
        const geometry = mergeBoxes(list);
        return geometry === null ? [] : [{ material, geometry }];
      }),
    [boxes],
  );

  useEffect(
    () => () => {
      for (const part of parts) part.geometry.dispose();
    },
    [parts],
  );

  return (
    <>
      {parts.map(({ material, geometry }) => (
        <mesh
          key={material}
          geometry={geometry}
          material={structureMaterial(material)}
          castShadow={false}
          receiveShadow={false}
          userData={{ kind: 'structure' }}
        />
      ))}
    </>
  );
}
