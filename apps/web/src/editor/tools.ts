import type { EditorTool } from './store';

/** Libellé, pictogramme et raccourci de chaque outil. */
export const TOOL_INFO: Record<EditorTool, { label: string; icon: string; key: string }> = {
  spray: { label: 'Bombe', icon: '💨', key: 'B' },
  marker: { label: 'Marqueur', icon: '🖊️', key: 'M' },
  brush: { label: 'Pinceau', icon: '🖌️', key: 'P' },
  roller: { label: 'Rouleau', icon: '🧻', key: 'R' },
  stencil: { label: 'Pochoir', icon: '⭐', key: 'S' },
  shape: { label: 'Formes', icon: '📐', key: 'L' },
  eraser: { label: 'Gomme', icon: '🧽', key: 'E' },
  fill: { label: 'Pot de peinture', icon: '🪣', key: 'G' },
  eyedropper: { label: 'Pipette', icon: '💧', key: 'I' },
};
