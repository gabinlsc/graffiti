import { BUILDING_CONFIG, type FloorResponse, type FloorWall } from '@opengraffiti/shared';
import { viewpointFor } from '../physics/lod';
import { useWorld } from '../store';

const STATUS_COLOR: Record<FloorWall['status'], string> = {
  free: '#e6e6e3',
  in_progress: '#ff2bd6',
  published: '#22e3f0',
};
const STATUS_LABEL: Record<FloorWall['status'], string> = {
  free: 'libre',
  in_progress: 'en cours',
  published: 'publié',
};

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
 * Plan de l'étage vu de dessus (touche M) : chaque mur coloré selon son statut,
 * un clic téléporte devant lui.
 */
export function FloorPlan({ floor }: { floor: FloorResponse }) {
  const requestTeleport = useWorld((state) => state.requestTeleport);
  const togglePlan = useWorld((state) => state.togglePlan);
  const { width, depth } = BUILDING_CONFIG.footprint;
  const margin = 2;
  // Les faces extérieures de la façade ne sont pas accessibles à pied : absentes du plan.
  const interiorWalls = floor.walls.filter((w) => w.zoneCode !== 'Z00');

  const go = (wall: FloorWall) => {
    requestTeleport(viewpointFor(wall, floor.elevation));
    togglePlan(false);
  };

  return (
    <section
      aria-label={`Plan — ${floor.name}`}
      className="pointer-events-auto absolute inset-x-4 top-16 mx-auto max-w-4xl rounded-2xl border border-concrete-700 bg-concrete-950/95 p-4"
    >
      <header className="mb-3 flex items-center justify-between">
        <h2 className="font-tag text-2xl text-neon-cyan">Plan — {floor.name}</h2>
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
      </header>
      <svg
        viewBox={`${String(-width / 2 - margin)} ${String(-depth / 2 - margin)} ${String(width + margin * 2)} ${String(depth + margin * 2)}`}
        className="h-auto w-full"
        role="img"
        aria-label="Plan de l’étage, murs cliquables"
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
        {interiorWalls.map((wall) => {
          const [x1, z1, x2, z2] = endpoints(wall);
          return (
            <line
              key={wall.code}
              x1={x1}
              y1={z1}
              x2={x2}
              y2={z2}
              stroke={STATUS_COLOR[wall.status]}
              strokeWidth={0.35}
              strokeLinecap="round"
              className="cursor-pointer hover:opacity-70"
              tabIndex={0}
              role="button"
              aria-label={`${wall.code}, ${STATUS_LABEL[wall.status]}`}
              onClick={() => {
                go(wall);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') go(wall);
              }}
            />
          );
        })}
      </svg>
    </section>
  );
}
