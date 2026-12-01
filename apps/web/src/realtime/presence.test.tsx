import { render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { avatarColor } from '../world/scene/avatarColor';
import { livePose } from '../world/livePose';
import { useWorld } from '../world/store';
import { FloorPicker } from '../world/hud/FloorPicker';
import { bindPresence, hasMoved, usePresence, usePresenceReporter } from './presence';
import type { AppSocket } from './socket';

const { fakeSocket } = vi.hoisted(() => {
  const handlers = new Map<string, (payload?: unknown) => void>();
  const emitted: [string, unknown][] = [];
  return {
    fakeSocket: {
      connected: true,
      emitted,
      on: (event: string, handler: (payload?: unknown) => void) => {
        handlers.set(event, handler);
      },
      off: () => undefined,
      emit: (event: string, payload?: unknown) => {
        emitted.push([event, payload]);
      },
      trigger: (event: string, payload?: unknown) => {
        handlers.get(event)?.(payload);
      },
    },
  };
});

vi.mock('./socket', () => ({ getSocket: () => fakeSocket }));

const pose = { floorIndex: 0, x: 0, y: 0, z: 0, yaw: 0, visible: true };

describe('présence', () => {
  beforeEach(() => {
    fakeSocket.emitted.length = 0;
    usePresence.setState({ selfId: null, floors: {}, counts: { total: 0, floors: {} } });
  });

  afterEach(() => {
    vi.useRealTimers();
    livePose.active = false;
  });

  it('range les visiteurs par étage, sans se compter soi-même', () => {
    bindPresence(fakeSocket as unknown as AppSocket);
    fakeSocket.trigger('presence:welcome', { id: 'moi' });
    fakeSocket.trigger('presence:floor', {
      floorIndex: 3,
      people: [
        { id: 'moi', pseudo: 'nacre', x: 0, y: 12, z: 0, yaw: 0 },
        { id: 'autre', pseudo: null, x: 1, y: 12, z: 1, yaw: 0 },
      ],
    });
    fakeSocket.trigger('presence:counts', { total: 2, floors: { '3': 2 } });
    const state = usePresence.getState();
    expect(state.floors[3]?.map((p) => p.id)).toEqual(['autre']);
    expect(state.counts.total).toBe(2);
  });

  it('n’envoie sa position que si elle change, et disparaît en quittant la vue', () => {
    vi.useFakeTimers();
    Object.assign(livePose, { x: 1, y: 0, z: 2, yaw: 0, floor: 0, active: true });
    const { unmount, rerender } = renderHook(
      ({ visible }) => {
        usePresenceReporter(visible);
      },
      { initialProps: { visible: true } },
    );

    vi.advanceTimersByTime(250);
    vi.advanceTimersByTime(250);
    expect(fakeSocket.emitted).toEqual([
      ['presence:update', { floorIndex: 0, x: 1, y: 0, z: 2, yaw: 0, visible: true }],
    ]);

    livePose.x = 3;
    vi.advanceTimersByTime(250);
    expect(fakeSocket.emitted).toHaveLength(2);

    // Passer en mode discret renvoie la position avec `visible: false`.
    rerender({ visible: false });
    vi.advanceTimersByTime(250);
    expect(fakeSocket.emitted.at(-1)).toEqual([
      'presence:update',
      { floorIndex: 0, x: 3, y: 0, z: 2, yaw: 0, visible: false },
    ]);

    unmount();
    expect(fakeSocket.emitted.at(-1)).toEqual(['presence:leave', undefined]);
  });

  it('ignore les micro-mouvements', () => {
    expect(hasMoved(null, pose)).toBe(true);
    expect(hasMoved(pose, { ...pose, x: 0.01, yaw: 0.01 })).toBe(false);
    expect(hasMoved(pose, { ...pose, floorIndex: 1 })).toBe(true);
    expect(hasMoved(pose, { ...pose, yaw: 0.2 })).toBe(true);
  });

  it('donne une couleur stable à chaque visiteur', () => {
    expect(avatarColor('abc')).toBe(avatarColor('abc'));
    expect(avatarColor('abc')).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('affiche le nombre de visiteurs par étage', () => {
    usePresence.setState({ counts: { total: 3, floors: { '1': 3 } } });
    useWorld.setState({ floor: 0 });
    render(
      <FloorPicker
        building={
          {
            id: 1,
            slug: 'b',
            name: 'B',
            floorHeight: 4,
            floors: [
              { index: 0, name: 'Rez-de-chaussée', elevation: 0, walls: { free: 2 } },
              { index: 1, name: '1er étage', elevation: 4, walls: { free: 1 } },
            ],
          } as never
        }
      />,
    );
    expect(screen.getByText('👥 3')).toBeInTheDocument();
  });
});
