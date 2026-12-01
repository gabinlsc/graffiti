import { SIZE_MAX, SIZE_MIN, type EditorTool } from './store';

export type ShortcutAction =
  | { kind: 'tool'; tool: EditorTool }
  | { kind: 'size'; delta: 1 | -1 }
  | { kind: 'opacity'; value: number }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'fit' }
  | { kind: 'toggleUi' }
  | { kind: 'help' };

const TOOL_KEYS: Record<string, EditorTool> = {
  KeyB: 'spray',
  KeyM: 'marker',
  KeyP: 'brush',
  KeyR: 'roller',
  KeyS: 'stencil',
  KeyL: 'shape',
  KeyE: 'eraser',
  KeyG: 'fill',
  KeyI: 'eyedropper',
};

interface KeyLike {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Raccourci correspondant à une touche (§7.8). Les lettres sont lues par position
 * physique pour les outils (« B » reste au même endroit en AZERTY et QWERTY), les
 * symboles par caractère produit (« [ », « ? »).
 */
export function shortcutFor(event: KeyLike): ShortcutAction | null {
  const mod = event.ctrlKey || event.metaKey;
  if (mod) {
    if (event.code === 'KeyZ' || event.code === 'KeyW')
      return event.shiftKey ? { kind: 'redo' } : { kind: 'undo' };
    if (event.code === 'KeyY') return { kind: 'redo' };
    if (event.code === 'Digit0' || event.code === 'Numpad0') return { kind: 'fit' };
    return null;
  }
  if (event.altKey) return null;
  if (event.key === 'Tab') return { kind: 'toggleUi' };
  if (event.key === '?') return { kind: 'help' };
  if (event.key === '[') return { kind: 'size', delta: -1 };
  if (event.key === ']') return { kind: 'size', delta: 1 };
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1];
  if (digit !== undefined)
    return { kind: 'opacity', value: digit === '0' ? 1 : Number(digit) / 10 };
  const tool = TOOL_KEYS[event.code];
  return tool === undefined ? null : { kind: 'tool', tool };
}

/** Taille suivante : pas proportionnel, pour aller vite des petites aux grandes tailles. */
export function nextSize(size: number, delta: 1 | -1): number {
  const step = Math.max(1, Math.round(size * 0.15));
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, size + delta * step));
}
