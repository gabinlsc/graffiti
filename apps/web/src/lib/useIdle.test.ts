import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersSaveData, useIdle } from './useIdle';

type IdleWindow = Window & { requestIdleCallback?: unknown; cancelIdleCallback?: unknown };

describe('useIdle', () => {
  afterEach(() => {
    const w = window as IdleWindow;
    delete w.requestIdleCallback;
    delete w.cancelIdleCallback;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('attend le repos du navigateur', () => {
    let run: (() => void) | undefined;
    const w = window as IdleWindow;
    w.requestIdleCallback = (callback: () => void) => {
      run = callback;
      return 1;
    };
    w.cancelIdleCallback = () => undefined;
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
