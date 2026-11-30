import { MeshStandardMaterial } from 'three';

const GROUND = new MeshStandardMaterial({ color: '#18181a', roughness: 1 });

interface NightEnvironmentProps {
  fogNear?: number;
  fogFar?: number;
  /** Lumière d'ambiance : plus forte à l'intérieur, où la lune n'entre que par les fenêtres. */
  ambient?: number;
}

/** Nuit urbaine : lumière lunaire froide, ambiance faible, sol de friche, brouillard. */
export function NightEnvironment({
  fogNear = 30,
  fogFar = 160,
  ambient = 0.18,
}: NightEnvironmentProps) {
  return (
    <>
      <color attach="background" args={['#07080c']} />
      <fog attach="fog" args={['#07080c', fogNear, fogFar]} />
      <ambientLight intensity={ambient} color="#8ea0c8" />
      <hemisphereLight args={['#3a4870', '#0b0b0d', ambient * 2]} />
      <directionalLight position={[-40, 80, 30]} intensity={0.9} color="#b8c8ff" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} material={GROUND}>
        <planeGeometry args={[600, 600]} />
      </mesh>
    </>
  );
}

/** Projecteurs de chantier posés au sol, qui éclairent les façades par en dessous. */
export function WorkLights() {
  const spots: [number, number, number][] = [
    [-30, 0.5, 22],
    [26, 0.5, 24],
    [34, 0.5, -16],
    [-34, 0.5, -20],
  ];
  return (
    <>
      {spots.map(([x, y, z]) => (
        <spotLight
          key={`${String(x)}:${String(z)}`}
          position={[x, y, z]}
          target-position={[x * 0.2, 18, z * 0.2]}
          angle={0.55}
          penumbra={0.8}
          intensity={900}
          distance={90}
          decay={1.6}
          color="#ffc27a"
        />
      ))}
    </>
  );
}
