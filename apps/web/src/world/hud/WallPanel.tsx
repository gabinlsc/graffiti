import { useEffect, useState } from 'react';
import { useWallDetail } from '../../api/building';
import { errorMessage } from '../../api/client';
import { formatSince } from '../format';

const STATUS_TEXT = {
  free: 'Mur libre',
  in_progress: 'En cours de peinture',
  published: 'Graff publié',
} as const;

/** Panneau latéral d'un mur sélectionné : aperçu, auteur, statut, partage. */
export function WallPanel({ code, onClose }: { code: string; onClose: () => void }) {
  const detail = useWallDetail(code);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const share = async () => {
    const url = `${window.location.origin}/mur/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt('Copie ce lien :', url);
    }
  };

  const wall = detail.data?.wall;
  const version = wall?.currentVersion ?? null;

  return (
    <aside
      aria-label={`Mur ${code}`}
      className="pointer-events-auto absolute inset-y-0 right-0 flex w-full max-w-sm flex-col gap-4 overflow-y-auto border-l border-concrete-700 bg-concrete-950/95 p-5 sm:top-14"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-concrete-400">{code}</p>
          <h2 className="font-tag text-2xl text-neon-cyan">
            {version !== null && !version.hidden
              ? (version.title ?? 'Sans titre')
              : wall !== undefined
                ? STATUS_TEXT[wall.status]
                : 'Mur'}
          </h2>
          {detail.data !== undefined && (
            <p className="text-sm text-concrete-400">{detail.data.floorName}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer le panneau"
          className="rounded-lg px-2 py-1 text-concrete-400 hover:text-neon-cyan focus-visible:outline-2 focus-visible:outline-neon-cyan"
        >
          ✕
        </button>
      </header>

      {detail.isPending && <div className="h-40 animate-pulse rounded-xl bg-concrete-900" />}
      {detail.isError && <p className="text-neon-magenta">{errorMessage(detail.error)}</p>}

      {wall !== undefined && (
        <>
          {version?.textures != null ? (
            <img
              src={version.textures.medium}
              alt={`${version.title ?? 'Graff sans titre'} par ${version.author.pseudo}`}
              className="w-full rounded-xl border border-concrete-700"
              style={{ aspectRatio: `${String(wall.canvasW)} / ${String(wall.canvasH)}` }}
            />
          ) : (
            <div
              className="flex w-full items-center justify-center rounded-xl border border-dashed border-concrete-700 text-sm text-concrete-400"
              style={{ aspectRatio: `${String(wall.canvasW)} / ${String(wall.canvasH)}` }}
            >
              {version?.hidden === true ? 'Recouvert en attendant la modération' : 'Surface brute'}
            </div>
          )}

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-concrete-400">Statut</dt>
            <dd>{STATUS_TEXT[wall.status]}</dd>
            {wall.lockedBy !== null && (
              <>
                <dt className="text-concrete-400">Par</dt>
                <dd>
                  {wall.lockedBy.pseudo}
                  {wall.lockedSince !== null && ` · ${formatSince(wall.lockedSince, new Date())}`}
                </dd>
              </>
            )}
            {version !== null && (
              <>
                <dt className="text-concrete-400">Auteur</dt>
                <dd>{version.author.pseudo}</dd>
                <dt className="text-concrete-400">Publié le</dt>
                <dd>
                  {new Date(version.publishedAt).toLocaleDateString('fr-FR', { dateStyle: 'long' })}
                </dd>
                <dt className="text-concrete-400">J’aime</dt>
                <dd>❤ {version.likeCount}</dd>
              </>
            )}
            <dt className="text-concrete-400">Taille</dt>
            <dd>
              {wall.widthM.toFixed(1)} × {wall.heightM.toFixed(1)} m
            </dd>
          </dl>

          <button
            type="button"
            onClick={() => {
              void share();
            }}
            className="rounded-lg border border-concrete-700 px-4 py-2.5 font-semibold hover:border-neon-cyan focus-visible:outline-2 focus-visible:outline-neon-cyan"
          >
            {copied ? 'Lien copié !' : 'Partager ce mur'}
          </button>
        </>
      )}
    </aside>
  );
}
