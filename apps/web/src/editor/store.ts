import type { Cap } from '@opengraffiti/shared';
import { create } from 'zustand';
import { pushRecent } from './color';

export const EDITOR_TOOLS = [
  'spray',
  'marker',
  'brush',
  'roller',
  'stencil',
  'shape',
  'eraser',
  'fill',
  'eyedropper',
] as const;
export type EditorTool = (typeof EDITOR_TOOLS)[number];
export type ShapeKind = 'line' | 'rect' | 'ellipse';

export interface ReferenceImage {
  /** URL locale (blob:) : l'image ne quitte jamais le navigateur. */
  url: string;
  opacity: number;
}

export interface EditorState {
  tool: EditorTool;
  shapeKind: ShapeKind;
  /** Rendu des formes : bombé (bombe) ou net (marqueur). */
  shapeStyle: 'spray' | 'marker';
  color: string;
  recent: string[];
  size: number;
  /** Pression / opacité de la peinture, 0,1 → 1. */
  opacity: number;
  cap: Cap;
  stabilizer: number;
  tolerance: number;
  stencilId: string;
  stencilSize: number;
  activeSlot: number;
  zoom: number;
  panX: number;
  panY: number;
  uiHidden: boolean;
  helpOpen: boolean;
  reference: ReferenceImage | null;
  /** Incrémenté à chaque changement du document, pour rafraîchir l'interface. */
  revision: number;
  /** Incrémenté pour demander « Ajuster la vue » à la toile. */
  fitToken: number;

  set: (patch: Partial<EditorState>) => void;
  setColor: (hex: string) => void;
  commitColor: () => void;
  bump: () => void;
  setView: (zoom: number, panX: number, panY: number) => void;
}

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;
export const SIZE_MIN = 1;
export const SIZE_MAX = 300;

export const useEditor = create<EditorState>((set, get) => ({
  tool: 'spray',
  shapeKind: 'line',
  shapeStyle: 'spray',
  color: '#ff2bd6',
  recent: [],
  size: 24,
  opacity: 1,
  cap: 'medium',
  stabilizer: 2,
  tolerance: 24,
  stencilId: 'etoile',
  stencilSize: 200,
  activeSlot: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
  uiHidden: false,
  helpOpen: false,
  reference: null,
  revision: 0,
  fitToken: 0,

  set: (patch) => {
    set(patch);
  },
  setColor: (hex) => {
    set({ color: hex.toLowerCase() });
  },
  /** La couleur entre dans les récentes au moment où elle sert à peindre. */
  commitColor: () => {
    set({ recent: pushRecent(get().recent, get().color) });
  },
  bump: () => {
    set((s) => ({ revision: s.revision + 1 }));
  },
  setView: (zoom, panX, panY) => {
    set({ zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)), panX, panY });
  },
}));
