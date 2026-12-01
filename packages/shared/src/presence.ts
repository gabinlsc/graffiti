import { z } from 'zod';

/** Rythmes et limites de la présence en direct. */
export const PRESENCE = {
  /** Le navigateur envoie sa position au plus à ce rythme, et seulement s'il a bougé. */
  sendIntervalMs: 250,
  /** Le serveur diffuse les étages modifiés à ce rythme. */
  broadcastIntervalMs: 250,
  /** Compteurs du bâtiment (personnes par étage). */
  countsIntervalMs: 5_000,
  /** Une position sans nouvelle depuis ce délai est oubliée (onglet en veille…). */
  staleMs: 30_000,
  /** Silhouettes affichées par étage, au plus : les plus récemment actives. */
  maxPerFloor: 40,
} as const;

const coordinate = z.number().min(-1000).max(1000);

/** `presence:update` : position du visiteur dans le bâtiment. */
export const presenceUpdateSchema = z.object({
  floorIndex: z.number().int().min(-10).max(200),
  x: coordinate,
  y: coordinate,
  z: coordinate,
  yaw: z.number(),
  /** `false` en mode discret : compté sur l'étage, mais pas dessiné chez les autres. */
  visible: z.boolean(),
});
export type PresenceUpdate = z.infer<typeof presenceUpdateSchema>;

export interface PresencePerson {
  /** Identifiant opaque, propre à une connexion (jamais l'identifiant du compte). */
  id: string;
  /** `null` pour un visiteur non connecté. */
  pseudo: string | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface PresenceFloorEvent {
  floorIndex: number;
  people: PresencePerson[];
}

export interface PresenceCountsEvent {
  total: number;
  /** Personnes par étage (index en clé) ; les étages vides sont absents. */
  floors: Record<string, number>;
}

/** Envoyé à la connexion : permet au navigateur de ne pas se dessiner lui-même. */
export interface PresenceWelcomeEvent {
  id: string;
}
