import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersSaveData, useIdle } from './useIdle';

describe('useIdle', () => {
  afterEach(() => {
    // jsdom ne fournit pas ces fonctions : on retire celles posées par le test.
    Reflect.deleteProperty(window, 'requestIdleCallback');
    Reflect.deleteProperty(window, 'cancelIdleCallback');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('attend le repos du navigateur', () => {
    let run: (() => void) | undefined;
    Object.assign(window, {
      requestIdleCallback: (callback: () => void) => {
        run = callback;
        return 1;
      },
      cancelIdleCallback: () => undefined,
    });
    const { result, unmount } = renderHook(() => useIdle());
    expect(result.current).toBe(false);
    act(() => {
      run?.();
    });
    expect(result.current).toBe(true);
    unmount();
  });

  it('se rabat sur une courte attente sans requestIdleCallback', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useIdle());
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current).toBe(true);
  });

  it('détecte le mode économie de données', () => {
    expect(prefersSaveData()).toBe(false);
    vi.stubGlobal('navigator', { connection: { saveData: true } });
    expect(prefersSaveData()).toBe(true);
  });
});
