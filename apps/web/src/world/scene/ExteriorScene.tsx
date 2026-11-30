import { OrbitControls } from '@react-three/drei';
import { BUILDING_CONFIG } from '@opengraffiti/shared';
import { useExterior } from '../../api/building';
import { useWorld } from '../store';
import { Effects } from './Effects';
import { NightEnvironment, WorkLights } from './Environment';
import { ExteriorView } from './ExteriorView';

const ROOF_HEIGHT = (BUILDING_CONFIG.upperFloorCount + 1) * BUILDING_CONFIG.floorHeight;

/** Vue extérieure de l'accueil : orbite lente, reprise en main limitée (pas sous le sol). */
export function ExteriorScene() {
  const exterior = useExterior();
  const settings = useWorld((state) => state.settings);

  return (
    <>
      <NightEnvironment ambient={0.3} />
      <WorkLights />
      {exterior.data !== undefined && <ExteriorView exterior={exterior.data} />}
      <OrbitControls
        target={[0, ROOF_HEIGHT * 0.45, 0]}
        autoRotate={!settings.reducedMotion}
        autoRotateSpeed={0.35}
        enablePan={false}
        minDistance={35}
        maxDistance={140}
        minPolarAngle={0.35}
        maxPolarAngle={Math.PI / 2 - 0.05}
      />
      {settings.effects && <Effects grain={!settings.reducedMotion} />}
    </>
  );
}
