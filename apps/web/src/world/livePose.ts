/**
 * Dernière position du joueur, écrite à chaque image par les contrôles et lue par la présence.
 * Un simple objet mutable : passer par le store provoquerait un rendu React par image.
 */
export const livePose = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  floor: 0,
  /** Faux tant que les contrôles du joueur ne sont pas montés. */
  active: false,
};
