import { describe, expect, it } from 'vitest';
import { PresenceTracker } from './presence.js';

const at = (floorIndex: number, x = 1, visible = true) => ({
  floorIndex,
  x,
  y: floorIndex * 4,
  z: 2.345678,
  yaw: 0.5,
  visible,
});

describe('PresenceTracker', () => {
  it('ne rediffuse que les étages modifiés, y compris celui qu’on quitte', () => {
    const tracker = new PresenceTracker({ staleMs: 1000, maxPerFloor: 10 });
    tracker.update('s1', { id: 'a', pseudo: 'nacre' }, at(2), 0);
    expect(tracker.flush(0)).toEqual([
      { floorIndex: 2, people: [{ id: 'a', pseudo: 'nacre', x: 1, y: 8, z: 2.35, yaw: 0.5 }] },
    ]);
    expect(tracker.flush(10)).toEqual([]);

    tracker.update('s1', { id: 'a', pseudo: 'nacre' }, at(3), 20);
    expect(tracker.flush(20).map((e) => [e.floorIndex, e.people.length])).toEqual([
      [2, 0],
      [3, 1],
    ]);

    tracker.remove('s1');
    tracker.remove('inconnu');
    expect(tracker.flush(30)).toEqual([{ floorIndex: 3, people: [] }]);
  });

  it('compte les discrets sans les dessiner, et oublie les positions périmées', () => {
    const tracker = new PresenceTracker({ staleMs: 1000, maxPerFloor: 10 });
    tracker.update('s1', { id: 'a', pseudo: null }, at(0), 0);
    tracker.update('s2', { id: 'b', pseudo: 'rade' }, at(0, 5, false), 500);
    expect(tracker.snapshot(0).people.map((p) => p.id)).toEqual(['a']);
    expect(tracker.countsIfChanged()).toEqual({ total: 2, floors: { '0': 2 } });
    expect(tracker.countsIfChanged()).toBeNull();

    tracker.flush(600);
    expect(tracker.flush(1200)).toEqual([{ floorIndex: 0, people: [] }]);
    expect(tracker.counts()).toEqual({ total: 1, floors: { '0': 1 } });
  });

  it('limite le nombre de silhouettes aux plus récemment actives', () => {
    const tracker = new PresenceTracker({ staleMs: 10_000, maxPerFloor: 2 });
    for (let i = 0; i < 4; i++)
      tracker.update(`s${String(i)}`, { id: String(i), pseudo: null }, at(1), i);
    expect(tracker.snapshot(1).people.map((p) => p.id)).toEqual(['3', '2']);
  });
});
