import type { BuildingResponse } from '@opengraffiti/shared';
import { usePresence } from '../../realtime/presence';
import { useWorld } from '../store';
import { corridorSpawn } from './spawn';

/** Panneau « Aller à l'étage » : liste des niveaux et murs libres, téléportation avec fondu. */
export function FloorPicker({ building }: { building: BuildingResponse }) {
  const current = useWorld((state) => state.floor);
  const requestTeleport = useWorld((state) => state.requestTeleport);
  const toggle = useWorld((state) => state.toggleFloorPicker);
  const people = usePresence((state) => state.counts.floors);

  return (
    <section
      aria-label="Aller à l’étage"
      className="pointer-events-auto absolute right-4 top-16 max-h-[calc(100dvh-6rem)] w-72 overflow-y-auto rounded-2xl border border-concrete-700 bg-concrete-950/95 p-3"
    >
      <h2 className="mb-2 px-2 font-tag text-xl text-neon-cyan">Aller à l’étage</h2>
      <ul className="flex flex-col-reverse gap-1">
        {building.floors.map((floor) => (
          <li key={floor.index}>
            <button
              type="button"
              aria-current={floor.index === current ? 'location' : undefined}
              onClick={() => {
                requestTeleport(corridorSpawn(floor.index, floor.elevation));
                toggle(false);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-concrete-900 focus-visible:outline-2 focus-visible:outline-neon-cyan aria-[current=location]:bg-concrete-900 aria-[current=location]:text-neon-cyan"
            >
              <span>{floor.name}</span>
              <span className="text-xs text-concrete-400">
                {(people[String(floor.index)] ?? 0) > 0 && (
                  <span className="mr-2 text-neon-cyan">👥 {people[String(floor.index)]}</span>
                )}
                {floor.walls.free} libre{floor.walls.free > 1 ? 's' : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
