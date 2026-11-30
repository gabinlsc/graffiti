/**
 * Entrées tactiles partagées entre la surcouche DOM (joystick, zone de regard)
 * et la boucle de rendu, sans passer par React à chaque mouvement de doigt.
 */
export const touchInput = {
  /** Joystick : x = latéral, y = avant (-1 → 1). */
  move: { x: 0, y: 0 },
  /** Déplacement du regard accumulé depuis la dernière image, en pixels. */
  look: { x: 0, y: 0 },
};

export function consumeLook(): { x: number; y: number } {
  const look = { ...touchInput.look };
  touchInput.look.x = 0;
  touchInput.look.y = 0;
  return look;
}
