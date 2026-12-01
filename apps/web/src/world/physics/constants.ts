/** Paramètres du déplacement en vue première personne (mètres, secondes). */
export const PLAYER = {
  eyeHeight: 1.65,
  /** Hauteur du corps testée contre les murs : des genoux au sommet du crâne. */
  bodyBottom: 0.45,
  bodyTop: 1.8,
  radius: 0.3,
  walkSpeed: 3.2,
  runSpeed: 6,
  /** Marche franchissable sans sauter (contremarche d'escalier, seuil). */
  stepHeight: 0.45,
  gravity: 18,
  lookSensitivity: 0.0022,
} as const;
