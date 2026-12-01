import { describe, expect, it } from 'vitest';
import { nextSize, shortcutFor } from './shortcuts';

const key = (
  code: string,
  k = '',
  mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {},
) => ({
  code,
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('raccourcis', () => {
  it('choisit les outils par position de touche', () => {
    expect(shortcutFor(key('KeyB', 'b'))).toEqual({ kind: 'tool', tool: 'spray' });
    expect(shortcutFor(key('KeyR', 'r'))).toEqual({ kind: 'tool', tool: 'roller' });
    expect(shortcutFor(key('KeyG', 'g'))).toEqual({ kind: 'tool', tool: 'fill' });
    expect(shortcutFor(key('KeyX', 'x'))).toBeNull();
  });

  it('gère annuler et rétablir (Ctrl ou Cmd), y compris en AZERTY', () => {
    expect(shortcutFor(key('KeyZ', 'z', { ctrlKey: true }))).toEqual({ kind: 'undo' });
    expect(shortcutFor(key('KeyZ', 'Z', { metaKey: true, shiftKey: true }))).toEqual({
      kind: 'redo',
    });
    expect(shortcutFor(key('KeyW', 'z', { ctrlKey: true }))).toEqual({ kind: 'undo' });
    expect(shortcutFor(key('KeyY', 'y', { ctrlKey: true }))).toEqual({ kind: 'redo' });
    expect(shortcutFor(key('Digit0', '0', { ctrlKey: true }))).toEqual({ kind: 'fit' });
    expect(shortcutFor(key('KeyQ', 'q', { ctrlKey: true }))).toBeNull();
  });

  it('règle taille, pression, interface et aide', () => {
    expect(shortcutFor(key('BracketLeft', '['))).toEqual({ kind: 'size', delta: -1 });
    expect(shortcutFor(key('BracketRight', ']'))).toEqual({ kind: 'size', delta: 1 });
    expect(shortcutFor(key('Digit3', '"'))).toEqual({ kind: 'opacity', value: 0.3 });
    expect(shortcutFor(key('Digit0', 'à'))).toEqual({ kind: 'opacity', value: 1 });
    expect(shortcutFor(key('Tab', 'Tab'))).toEqual({ kind: 'toggleUi' });
    expect(shortcutFor(key('Comma', '?', { shiftKey: true }))).toEqual({ kind: 'help' });
    expect(shortcutFor(key('KeyB', 'b', { altKey: true }))).toBeNull();
  });

  it('fait varier la taille proportionnellement, dans les bornes', () => {
    expect(nextSize(10, 1)).toBe(12);
    expect(nextSize(100, -1)).toBe(85);
    expect(nextSize(1, -1)).toBe(1);
    expect(nextSize(300, 1)).toBe(300);
  });
});
