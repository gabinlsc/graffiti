import { BUILDING_CONFIG, type FloorWall } from '@opengraffiti/shared';
import { create } from 'zustand';

export interface PlayerPose {
  x: number;
  /** Hauteur des pieds. */
  y: number;
  z: number;
  /** Orientation horizontale de la caméra (0 = regarde vers -Z). */
  yaw: number;
}

export interface Settings {
  /** Bloom, vignette et grain. */
  effects: boolean;
  /** Pas d'orbite automatique ni de grain. */
  reducedMotion: boolean;
  /** Mode discret : compté parmi les visiteurs, mais invisible pour les autres. */
  discreet: boolean;
  /** Vue en plan, sans 3D (préférence d'accessibilité ou de confort). */
  view2d: boolean;
}

const SETTINGS_KEY = 'og.settings';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Réglages lus depuis le navigateur ; le stockage peut être indisponible (navigation privée…). */
function loadSettings(): Settings {
  const defaults: Settings = {
    effects: true,
    reducedMotion: prefersReducedMotion(),
    discreet: false,
    view2d: false,
  };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw === null) return defaults;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      effects: typeof parsed.effects === 'boolean' ? parsed.effects : defaults.effects,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : defaults.reducedMotion,
      discreet: typeof parsed.discreet === 'boolean' ? parsed.discreet : defaults.discreet,
      view2d: typeof parsed.view2d === 'boolean' ? parsed.view2d : defaults.view2d,
    };
  } catch {
    return defaults;
  }
}

function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Stockage indisponible : les réglages restent valables pour la session.
  }
}

interface WorldState {
  /** Étage où se trouve le joueur. */
  floor: number;
  /** Demande de téléportation, consommée par les contrôles du joueur. */
  teleport: PlayerPose | null;
  /** Fondu au noir en cours (changement d'étage, téléportation). */
  fading: boolean;
  hovered: FloorWall | null;
  selectedCode: string | null;
  planOpen: boolean;
  floorPickerOpen: boolean;
  pointerLocked: boolean;
  /** La souris a été verrouillée au moins une fois (l'aide de première visite disparaît). */
  hasLocked: boolean;
  settings: Settings;

  setFloor: (floor: number) => void;
  requestTeleport: (pose: PlayerPose) => void;
  consumeTeleport: () => PlayerPose | null;
  setHovered: (wall: FloorWall | null) => void;
  select: (code: string | null) => void;
  togglePlan: (open?: boolean) => void;
  toggleFloorPicker: (open?: boolean) => void;
  setPointerLocked: (locked: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
}

/** Durée du fondu au noir, la moitié avant la téléportation, la moitié après. */
export const FADE_MS = 300;

export const useWorld = create<WorldState>((set, get) => ({
  floor: 0,
  teleport: null,
  fading: false,
  hovered: null,
  selectedCode: null,
  planOpen: false,
  floorPickerOpen: false,
  pointerLocked: false,
  hasLocked: false,
  settings: loadSettings(),

  setFloor: (floor) => {
    if (get().floor !== floor) set({ floor });
  },
  requestTeleport: (pose) => {
    set({ fading: true });
    window.setTimeout(() => {
      set({ teleport: pose, floor: Math.round(pose.y / BUILDING_CONFIG.floorHeight) });
      window.setTimeout(() => {
        set({ fading: false });
      }, FADE_MS / 2);
    }, FADE_MS / 2);
  },
  consumeTeleport: () => {
    const pose = get().teleport;
    if (pose !== null) set({ teleport: null });
    return pose;
  },
  setHovered: (wall) => {
    // Comparaison par référence : un mur mis à jour en direct (nouveau statut) remplace l'ancien.
    if (get().hovered !== wall) set({ hovered: wall });
  },
  select: (code) => {
    set({ selectedCode: code });
  },
  togglePlan: (open) => {
    set((state) => ({ planOpen: open ?? !state.planOpen, floorPickerOpen: false }));
  },
  toggleFloorPicker: (open) => {
    set((state) => ({ floorPickerOpen: open ?? !state.floorPickerOpen, planOpen: false }));
  },
  setPointerLocked: (locked) => {
    set((state) => ({ pointerLocked: locked, hasLocked: state.hasLocked || locked }));
  },
  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    saveSettings(settings);
    set({ settings });
  },
}));
