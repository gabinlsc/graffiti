import { APP_NAME } from '@opengraffiti/shared';
import { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router';
import { useBuilding } from '../api/building';
import { useHealth } from '../api/health';
import { prefersSaveData, useIdle } from '../lib/useIdle';
import { useBuildingCountersRealtime } from '../realtime/useFloorRealtime';
import { StatusDot } from '../ui/StatusDot';
import { hasWebGL } from '../world/webgl';

const WorldCanvas = lazy(() => import('../world/WorldCanvas'));

function plural(n: number, singular: string, pluralForm: string): string {
  return `${n.toLocaleString('fr-FR')} ${n > 1 ? pluralForm : singular}`;
}

export function HomePage() {
  const health = useHealth();
  const building = useBuilding();
  useBuildingCountersRealtime();
  // La 3D décorative attend que le texte soit affiché, et s'efface si l'on économise ses données.
  const [webgl] = useState(() => hasWebGL() && !prefersSaveData());
  const idle = useIdle();
  const walls = building.data?.walls;

  return (
    <main className="relative flex flex-1 flex-col items-center justify-center gap-8 overflow-hidden px-4 text-center">
      {webgl && idle && (
        <div aria-hidden="true" className="absolute inset-0 -z-10">
          <Suspense fallback={null}>
            <WorldCanvas mode="exterior" />
          </Suspense>
        </div>
      )}
      <h1 className="font-tag text-6xl text-neon-cyan drop-shadow-[0_0_18px_rgba(34,227,240,0.45)] sm:text-8xl">
        {APP_NAME}
      </h1>
      <p className="max-w-xl text-lg text-concrete-100/90 drop-shadow">
        Un immense bâtiment abandonné, des centaines de murs bruts. Choisis le tien, réserve-le,
        peins-le.
      </p>
      {walls !== undefined && (
        <p className="rounded-full bg-concrete-950/70 px-4 py-1.5 text-sm" aria-live="polite">
          {plural(walls.published, 'mur peint', 'murs peints')} ·{' '}
          {plural(walls.inProgress, 'en cours', 'en cours')} ·{' '}
          {plural(walls.free, 'libre', 'libres')}
        </p>
      )}
      <Link
        to="/batiment"
        className="rounded-xl bg-neon-magenta px-8 py-3 text-lg font-bold text-concrete-950 shadow-[0_0_24px_rgba(255,43,214,0.45)] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon-cyan"
      >
        Entrer
      </Link>
      <Link to="/explorer" className="text-sm text-concrete-100/80 hover:text-neon-cyan">
        Voir les derniers graffs
      </Link>
      <p role="status" aria-live="polite">
        {health.isPending && <StatusDot tone="pending" label="Connexion au bâtiment…" />}
        {health.isError && (
          <StatusDot tone="error" label="Le bâtiment est injoignable pour le moment." />
        )}
        {health.isSuccess &&
          (health.data.status === 'ok' ? (
            <StatusDot tone="ok" label={`Bâtiment ouvert · version ${health.data.version}`} />
          ) : (
            <StatusDot
              tone="error"
              label="Le bâtiment est en maintenance, reviens dans un instant."
            />
          ))}
      </p>
    </main>
  );
}
