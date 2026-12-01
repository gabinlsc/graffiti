import {
  PRESENCE,
  type PresenceCountsEvent,
  type PresenceFloorEvent,
  type PresencePerson,
  type PresenceUpdate,
} from '@opengraffiti/shared';

interface Entry extends PresencePerson {
  floorIndex: number;
  visible: boolean;
  updatedAt: number;
}

/**
 * Positions des visiteurs, en mémoire : elles n'ont de valeur que dans l'instant et sont
 * renvoyées par les navigateurs plusieurs fois par seconde. Seuls les étages qui ont changé
 * sont rediffusés, au rythme fixe de `PRESENCE.broadcastIntervalMs`.
 */
export class PresenceTracker {
  private readonly entries = new Map<string, Entry>();
  private readonly dirty = new Set<number>();
  private lastCounts = '';

  constructor(private readonly options: { staleMs: number; maxPerFloor: number } = PRESENCE) {}

  update(
    key: string,
    person: { id: string; pseudo: string | null },
    at: PresenceUpdate,
    now: number,
  ): void {
    const previous = this.entries.get(key);
    if (previous !== undefined && previous.floorIndex !== at.floorIndex) {
      this.dirty.add(previous.floorIndex);
    }
    this.entries.set(key, {
      id: person.id,
      pseudo: person.pseudo,
      floorIndex: at.floorIndex,
      x: round(at.x),
      y: round(at.y),
      z: round(at.z),
      yaw: round(at.yaw),
      visible: at.visible,
      updatedAt: now,
    });
    this.dirty.add(at.floorIndex);
  }

  remove(key: string): void {
    const entry = this.entries.get(key);
    if (entry === undefined) return;
    this.entries.delete(key);
    this.dirty.add(entry.floorIndex);
  }

  /** Oublie les positions périmées et renvoie l'état des étages modifiés depuis le dernier appel. */
  flush(now: number): PresenceFloorEvent[] {
    for (const [key, entry] of this.entries) {
      if (now - entry.updatedAt > this.options.staleMs) {
        this.entries.delete(key);
        this.dirty.add(entry.floorIndex);
      }
    }
    const events = [...this.dirty].map((floorIndex) => ({
      floorIndex,
      people: this.visibleOn(floorIndex),
    }));
    this.dirty.clear();
    return events;
  }

  /** Compteurs du bâtiment, ou `null` s'ils n'ont pas changé depuis le dernier appel. */
  countsIfChanged(): PresenceCountsEvent | null {
    const counts = this.counts();
    const serialized = JSON.stringify(counts);
    if (serialized === this.lastCounts) return null;
    this.lastCounts = serialized;
    return counts;
  }

  counts(): PresenceCountsEvent {
    const floors: Record<string, number> = {};
    for (const entry of this.entries.values()) {
      const key = String(entry.floorIndex);
      floors[key] = (floors[key] ?? 0) + 1;
    }
    return { total: this.entries.size, floors };
  }

  snapshot(floorIndex: number): PresenceFloorEvent {
    return { floorIndex, people: this.visibleOn(floorIndex) };
  }

  private visibleOn(floorIndex: number): PresencePerson[] {
    return [...this.entries.values()]
      .filter((entry) => entry.floorIndex === floorIndex && entry.visible)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, this.options.maxPerFloor)
      .map(({ id, pseudo, x, y, z, yaw }) => ({ id, pseudo, x, y, z, yaw }));
  }
}

/** Au centimètre près : assez pour l'affichage, et des messages plus courts. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}
