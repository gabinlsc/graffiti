import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { Collider } from '../physics/collision';
import { moveWithCollisions } from '../physics/collision';
import { PLAYER } from '../physics/constants';
import { type WalkSurface, groundHeight } from '../physics/ground';
import { MOVEMENT_CODES, intentFromKeys, moveVector } from '../physics/input';
import { floorAt } from '../physics/lod';
import { consumeLook, touchInput } from '../physics/touch';
import { livePose } from '../livePose';
import { type PlayerPose, useWorld } from '../store';

const MAX_PITCH = Math.PI / 2 - 0.05;
/** Chute hors du bâtiment : retour au dernier point de téléportation. */
const FALL_LIMIT = -30;

interface PlayerControlsProps {
  spawn: PlayerPose;
  colliders: readonly Collider[];
  surfaces: readonly WalkSurface[];
  floors: readonly number[];
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * Vue première personne : souris verrouillée (ou glisser au doigt), touches par position
 * physique, collisions contre les murs, gravité, marches et escaliers.
 */
export function PlayerControls({ spawn, colliders, surfaces, floors }: PlayerControlsProps) {
  const { camera, gl } = useThree();
  const pose = useRef<PlayerPose>({ ...spawn });
  const lastSpawn = useRef<PlayerPose>({ ...spawn });
  const pitch = useRef(0);
  const velocityY = useRef(0);
  const keys = useRef(new Set<string>());
  const setFloor = useWorld((state) => state.setFloor);
  const setPointerLocked = useWorld((state) => state.setPointerLocked);

  useEffect(() => {
    const canvas = gl.domElement;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target) || !MOVEMENT_CODES.has(event.code)) return;
      keys.current.add(event.code);
      if (event.code.startsWith('Arrow')) event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      keys.current.delete(event.code);
    };
    // Fenêtre quittée : on relâche tout, sinon le joueur continuerait d'avancer.
    const onBlur = () => {
      keys.current.clear();
    };
    const onMouseMove = (event: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      pose.current.yaw -= event.movementX * PLAYER.lookSensitivity;
      pitch.current = Math.max(
        -MAX_PITCH,
        Math.min(MAX_PITCH, pitch.current - event.movementY * PLAYER.lookSensitivity),
      );
    };
    const onLockChange = () => {
      setPointerLocked(document.pointerLockElement === canvas);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('pointerlockchange', onLockChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointerlockchange', onLockChange);
    };
  }, [gl, setPointerLocked]);

  // La présence ne lit la position que tant que le joueur existe.
  useEffect(() => {
    livePose.active = true;
    return () => {
      livePose.active = false;
    };
  }, []);

  const floorTimer = useRef(0);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const p = pose.current;

    const teleport = useWorld.getState().consumeTeleport();
    if (teleport !== null) {
      Object.assign(p, teleport);
      lastSpawn.current = { ...teleport };
      pitch.current = 0;
      velocityY.current = 0;
    }

    const look = consumeLook();
    p.yaw -= look.x * PLAYER.lookSensitivity * 1.6;
    pitch.current = Math.max(
      -MAX_PITCH,
      Math.min(MAX_PITCH, pitch.current - look.y * PLAYER.lookSensitivity * 1.6),
    );

    // Tant que l'étage n'est pas chargé, le joueur reste en place (pas de chute dans le vide).
    if (surfaces.length > 0) {
      const intent = intentFromKeys(keys.current);
      if (touchInput.move.x !== 0 || touchInput.move.y !== 0) {
        intent.forward = touchInput.move.y;
        intent.strafe = touchInput.move.x;
      }
      const speed = intent.run ? PLAYER.runSpeed : PLAYER.walkSpeed;
      const delta = moveVector(intent, p.yaw, speed, dt);
      const moved = moveWithCollisions(p, delta, p.y, colliders);
      p.x = moved.x;
      p.z = moved.z;

      const ground = groundHeight(surfaces, p.x, p.z, p.y);
      if (p.y > ground + 0.001) {
        velocityY.current -= PLAYER.gravity * dt;
        p.y = Math.max(ground, p.y + velocityY.current * dt);
        if (p.y === ground) velocityY.current = 0;
      } else {
        // Marche ou escalier : le pied suit la surface.
        p.y = ground;
        velocityY.current = 0;
      }
      if (p.y < FALL_LIMIT) {
        Object.assign(p, lastSpawn.current);
        velocityY.current = 0;
      }
    }

    camera.position.set(p.x, p.y + PLAYER.eyeHeight, p.z);
    camera.rotation.set(pitch.current, p.yaw, 0, 'YXZ');
    livePose.x = p.x;
    livePose.y = p.y;
    livePose.z = p.z;
    livePose.yaw = p.yaw;
    livePose.floor = useWorld.getState().floor;

    floorTimer.current += dt;
    if (floorTimer.current > 0.25) {
      floorTimer.current = 0;
      setFloor(floorAt(p.y, floors));
    }
  });

  return null;
}
