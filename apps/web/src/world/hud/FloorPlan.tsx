import { BUILDING_CONFIG, type FloorResponse, type FloorWall } from '@opengraffiti/shared';
import { viewpointFor } from '../physics/lod';
import { useWorld } from '../store';
import { STATUS_COLOR, STATUS_LABEL } from './status';

/** Extrémités d'un mur dans le plan XZ. */
function endpoints(wall: FloorWall): [number, number, number, number] {
  const half = wall.widthM / 2;
  const tx = Math.cos(wall.yaw);
  const tz = -Math.sin(wall.yaw);
  return [
    wall.position.x - tx * half,
    wall.position.z - tz * half,
    wall.position.x + tx * half,
    wall.position.z + tz * half,
  ];
}

/**
 * Plan SVG d'un étage : chaque mur coloré selon son statut, activable à la souris comme au
 * clavier. Partagé par le plan de la vue 3D et par la vue 2D.
 */
export function FloorPlanSvg({
  floor,
  onPick,
  highlighted = null,
  includeFacade = false,
}: {
  floor: FloorResponse;
  onPick: (wall: FloorWall) => void;
  highlighted?: string | null;
  includeFacade?: boolean;
}) {
  const { width, depth } = BUILDING_CONFIG.footprint;
  const margin = 2;
  const walls = includeFacade ? floor.walls : floor.walls.filter((w) => w.zoneCode !== 'Z00');
  return (
    <svg
      viewBox={`${String(-width / 2 - margin)} ${String(-depth / 2 - margin)} ${String(width + margin * 2)} ${String(depth + margin * 2)}`}
      className="h-auto w-full"
      role="group"
      aria-label={`Plan — ${floor.name}, murs cliquables`}
    >
      {floor.zones
        .filter((zone) => zone.kind !== 'FACADE')
        .map((zone) => (
          <rect
            key={zone.code}
            x={zone.bounds.minX}
            y={zone.bounds.minZ}
            width={zone.bounds.maxX - zone.bounds.minX}
            height={zone.bounds.maxZ - zone.bounds.minZ}
            fill={zone.kind === 'CORRIDOR' ? '#202024' : '#18181b'}
            stroke="#3a3a3f"
            strokeWidth={0.05}
          />
        ))}
      {walls.map((wall) => {
        const [x1, z1, x2, z2] = endpoints(wall);
        return (
          <line
            key={wall.code}
            x1={x1}
            y1={z1}
            x2={x2}
            y2={z2}
            stroke={STATUS_COLOR[wall.status]}
            strokeWidth={wall.code === highlighted ? 0.6 : 0.35}
            strokeLinecap="round"
            className="cursor-pointer outline-none hover:opacity-70 focus-visible:opacity-70"
            tabIndex={0}
            role="button"
            aria-label={`${wall.code}, ${STATUS_LABEL[wall.status]}`}
            aria-pressed={wall.code === highlighted}
            onClick={() => {
              onPick(wall);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onPick(wall);
              }
            }}
          />
        );
      })}
    </svg>
  );
}

/** Plan de l'étage vu de dessus (touche M) : un clic téléporte devant le mur. */
export function FloorPlan({ floor }: { floor: FloorResponse }) {
  const requestTeleport = useWorld((state) => state.requestTeleport);
  const togglePlan = useWorld((state) => state.togglePlan);

  return (
    <section
      aria-label={`Plan — ${floor.name}`}
      className="pointer-events-auto absolute inset-x-4 top-16 mx-auto max-w-4xl rounded-2xl border border-concrete-700 bg-concrete-950/95 p-4"
    >
      <header className="mb-3 flex items-center justify-between">
        <h2 className="font-tag text-2xl text-neon-cyan">Plan — {floor.name}</h2>
        <StatusLegend />
      </header>
      <FloorPlanSvg
        floor={floor}
        onPick={(wall) => {
          requestTeleport(viewpointFor(wall, floor.elevation));
          togglePlan(false);
        }}
      />
    </section>
  );
}

export function StatusLegend() {
  return (
    <ul className="flex gap-3 text-xs text-concrete-400">
      {(['free', 'in_progress', 'published'] as const).map((status) => (
        <li key={status} className="flex items-center gap-1.5">
          <span
            className="inline-block h-1 w-4 rounded"
            style={{ background: STATUS_COLOR[status] }}
          />
          {STATUS_LABEL[status]}
        </li>
      ))}
    </ul>
  );
}
