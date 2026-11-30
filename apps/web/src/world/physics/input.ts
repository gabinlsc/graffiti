/**
 * Touches de déplacement par position physique (`KeyboardEvent.code`) :
 * « KeyW » est la touche Z sur un clavier AZERTY et W sur un QWERTY.
 * ZQSD et WASD fonctionnent donc sans aucune détection de disposition.
 */
const FORWARD = new Set(['KeyW', 'ArrowUp']);
const BACKWARD = new Set(['KeyS', 'ArrowDown']);
const LEFT = new Set(['KeyA', 'ArrowLeft']);
const RIGHT = new Set(['KeyD', 'ArrowRight']);
const RUN = new Set(['ShiftLeft', 'ShiftRight']);

export const MOVEMENT_CODES = new Set([...FORWARD, ...BACKWARD, ...LEFT, ...RIGHT, ...RUN]);

export interface MoveIntent {
  /** -1 (reculer) à 1 (avancer). */
  forward: number;
  /** -1 (gauche) à 1 (droite). */
  strafe: number;
  run: boolean;
}

export function intentFromKeys(pressed: ReadonlySet<string>): MoveIntent {
  const has = (set: Set<string>) => [...set].some((code) => pressed.has(code));
  return {
    forward: (has(FORWARD) ? 1 : 0) - (has(BACKWARD) ? 1 : 0),
    strafe: (has(RIGHT) ? 1 : 0) - (has(LEFT) ? 1 : 0),
    run: has(RUN),
  };
}

/**
 * Vecteur de déplacement au sol pour un regard orienté selon `yaw`
 * (caméra Three.js : yaw = 0 regarde vers -Z). Normalisé en diagonale.
 */
export function moveVector(
  intent: MoveIntent,
  yaw: number,
  speed: number,
  dt: number,
): { x: number; z: number } {
  const length = Math.hypot(intent.forward, intent.strafe);
  if (length === 0) return { x: 0, z: 0 };
  const f = intent.forward / length;
  const s = intent.strafe / length;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const distance = speed * dt;
  return {
    x: (-sin * f + cos * s) * distance,
    z: (-cos * f - sin * s) * distance,
  };
}
