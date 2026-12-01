import type { PresencePerson } from '@opengraffiti/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  CanvasTexture,
  CapsuleGeometry,
  BoxGeometry,
  type Group,
  MeshStandardMaterial,
  SRGBColorSpace,
  SpriteMaterial,
} from 'three';
import { usePresence } from '../../realtime/presence';
import { avatarColor } from './avatarColor';

const BODY = new CapsuleGeometry(0.28, 1.05, 4, 12);
const VISOR = new BoxGeometry(0.34, 0.1, 0.12);
/** Étiquette du pseudo dessinée sur un canevas : aucune police à télécharger. */
function labelMaterial(text: string, color: string): SpriteMaterial | null {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return null;
  ctx.fillStyle = 'rgba(10, 10, 12, 0.75)';
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 48, 16);
  ctx.fill();
  ctx.font = '600 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 33, 224);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return new SpriteMaterial({ map: texture, depthWrite: false, transparent: true });
}

function Avatar({ person }: { person: PresencePerson }) {
  const group = useRef<Group>(null);
  const color = avatarColor(person.id);
  const body = useMemo(() => new MeshStandardMaterial({ color: '#3a3a44', roughness: 0.8 }), []);
  const visor = useMemo(
    () => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.5 }),
    [color],
  );
  const label = useMemo(
    () => labelMaterial(person.pseudo ?? 'Visiteur', color),
    [person.pseudo, color],
  );
  useEffect(
    () => () => {
      body.dispose();
      visor.dispose();
      label?.map?.dispose();
      label?.dispose();
    },
    [body, visor, label],
  );

  // Les positions arrivent quatre fois par seconde : on glisse vers la dernière reçue.
  useFrame((_, delta) => {
    const g = group.current;
    if (g === null) return;
    const k = Math.min(1, delta * 10);
    if (g.userData.placed !== true) {
      g.position.set(person.x, person.y, person.z);
      g.rotation.y = person.yaw;
      g.userData.placed = true;
      return;
    }
    g.position.x += (person.x - g.position.x) * k;
    g.position.y += (person.y - g.position.y) * k;
    g.position.z += (person.z - g.position.z) * k;
    const turn = Math.atan2(
      Math.sin(person.yaw - g.rotation.y),
      Math.cos(person.yaw - g.rotation.y),
    );
    g.rotation.y += turn * k;
  });

  return (
    <group ref={group}>
      <mesh geometry={BODY} material={body} position-y={0.82} castShadow />
      <mesh geometry={VISOR} material={visor} position={[0, 1.42, -0.24]} />
      {label !== null && <sprite material={label} position-y={2.05} scale={[1.2, 0.3, 1]} />}
    </group>
  );
}

/** Silhouettes des autres visiteurs sur les étages affichés en détail. */
export function Avatars({ floors }: { floors: readonly number[] }) {
  const byFloor = usePresence((state) => state.floors);
  const people = floors.flatMap((index) => byFloor[index] ?? []);
  return (
    <>
      {people.map((person) => (
        <Avatar key={person.id} person={person} />
      ))}
    </>
  );
}
