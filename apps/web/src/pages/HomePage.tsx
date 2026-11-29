import { APP_NAME } from '@opengraffiti/shared';
import { useHealth } from '../api/health';
import { StatusDot } from '../ui/StatusDot';

export function HomePage() {
  const health = useHealth();

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-4 text-center">
      <h1 className="font-tag text-6xl text-neon-cyan drop-shadow-[0_0_18px_rgba(34,227,240,0.45)] sm:text-8xl">
        {APP_NAME}
      </h1>
      <p className="max-w-xl text-lg text-concrete-100/80">
        Un immense bâtiment abandonné, des centaines de murs bruts. Choisis le tien, réserve-le,
        peins-le.
      </p>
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
