import type { FloorWall, MeUser } from '@opengraffiti/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMe } from '../../api/auth';
import { useGraff, useToggleLike } from '../../api/social';
import { ReportForm } from '../../social/ReportForm';
import { TimelapsePlayer } from '../../social/TimelapsePlayer';
import { useWallDetail, useWallVersions } from '../../api/building';
import { errorMessage } from '../../api/client';
import { formatSince } from '../format';

const STATUS_TEXT = {
  free: 'Mur libre',
  in_progress: 'En cours de peinture',
  published: 'Graff publié',
} as const;

/** J'aime et time-lapse d'un graff publié. */
function GraffActions({ versionId, me }: { versionId: string; me: MeUser | null }) {
  const graff = useGraff(versionId);
  const toggle = useToggleLike(versionId);
  const [timelapse, setTimelapse] = useState(false);
  const [reporting, setReporting] = useState(false);
  if (graff.data === undefined) return null;
  const { likedByMe, likeCount } = graff.data;
  const canReport = me !== null && me.emailVerified && me.pseudo !== graff.data.author.pseudo;
  return (
    <div className="flex flex-wrap gap-2">
      {me === null ? (
        <Link
          to="/connexion"
          className="rounded-lg border border-concrete-700 px-3 py-2 text-sm hover:border-neon-magenta"
        >
          ❤ {likeCount} · Connecte-toi pour aimer
        </Link>
      ) : (
        <button
          type="button"
          aria-pressed={likedByMe}
          disabled={toggle.isPending}
          onClick={() => {
            toggle.mutate(!likedByMe);
          }}
          className="rounded-lg border border-concrete-700 px-3 py-2 text-sm hover:border-neon-magenta aria-pressed:border-neon-magenta aria-pressed:text-neon-magenta"
        >
          {likedByMe ? '❤' : '♡'} {likeCount} · {likedByMe ? 'Tu aimes' : 'J’aime'}
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          setTimelapse(true);
        }}
        className="rounded-lg border border-concrete-700 px-3 py-2 text-sm hover:border-neon-cyan"
      >
        ▶ Time-lapse
      </button>
      {canReport && !reporting && (
        <button
          type="button"
          onClick={() => {
            setReporting(true);
          }}
          className="rounded-lg border border-concrete-700 px-3 py-2 text-sm text-concrete-400 hover:border-neon-yellow hover:text-neon-yellow"
        >
          ⚑ Signaler
        </button>
      )}
      {reporting && (
        <div className="w-full">
          <ReportForm
            versionId={versionId}
            onClose={() => {
              setReporting(false);
            }}
          />
        </div>
      )}
      {timelapse && (
        <TimelapsePlayer
          graff={graff.data}
          onClose={() => {
            setTimelapse(false);
          }}
        />
      )}
    </div>
  );
}

/** « Voir les couches précédentes » : les versions publiées du mur, comme des strates. */
function VersionHistory({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const versions = useWallVersions(code, open);
  return (
    <details
      className="rounded-xl border border-concrete-700 p-3 text-sm"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary className="cursor-pointer text-concrete-400 hover:text-neon-cyan">
        Voir les couches précédentes
      </summary>
      {versions.isPending && open && <p className="mt-2 text-concrete-400">Chargement…</p>}
      <ol className="mt-2 flex flex-col gap-2">
        {versions.data?.versions.map((v) => (
          <li key={v.id} className="flex items-center gap-3">
            {v.textures === null ? (
              <span className="size-12 shrink-0 rounded bg-concrete-700" aria-hidden="true" />
            ) : (
              <img
                src={v.textures.thumb}
                alt=""
                className="size-12 shrink-0 rounded object-cover"
              />
            )}
            <div className="min-w-0">
              <p className="truncate">
                {v.hidden ? 'Version masquée' : (v.title ?? 'Sans titre')}{' '}
                {v.current && <span className="text-neon-cyan">· actuelle</span>}
              </p>
              <p className="text-xs text-concrete-400">
                {v.author.pseudo} · {new Date(v.publishedAt).toLocaleDateString('fr-FR')}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

const ACTION_CLASS =
  'rounded-lg bg-neon-magenta px-4 py-2.5 text-center font-semibold text-concrete-950 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon-cyan';

/** Action principale du panneau, selon le statut du mur et les droits du visiteur. */
function PaintAction({ wall, me }: { wall: FloorWall; me: MeUser | null }) {
  const paint = `/mur/${wall.code}/peindre`;
  const mine = me !== null && wall.lockedBy?.pseudo === me.pseudo;
  const author = me !== null && wall.currentVersion?.author.pseudo === me.pseudo;
  const paintable = wall.status === 'free' || mine || (wall.status === 'published' && author);
  if (!paintable) return null;

  if (me === null) {
    return (
      <Link to={`/connexion?retour=${paint}`} className={ACTION_CLASS}>
        Connecte-toi pour peindre
      </Link>
    );
  }
  if (!me.emailVerified) {
    return (
      <p className="text-sm text-neon-yellow">
        Confirme ton adresse email pour pouvoir peindre ce mur.
      </p>
    );
  }
  const label = mine
    ? 'Reprendre ma peinture'
    : author
      ? 'Peindre une nouvelle version'
      : 'Peindre ce mur';
  return (
    <Link to={paint} className={ACTION_CLASS}>
      {label}
    </Link>
  );
}

/** Panneau latéral d'un mur sélectionné : aperçu, auteur, statut, partage. */
export function WallPanel({ code, onClose }: { code: string; onClose: () => void }) {
  const detail = useWallDetail(code);
  const me = useMe();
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
                <dd>
                  <Link
                    to={`/graffeur/${version.author.pseudo}`}
                    className="text-neon-cyan hover:underline"
                  >
                    {version.author.pseudo}
                  </Link>
                </dd>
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

          {version !== null && !version.hidden && (
            <GraffActions versionId={version.id} me={me.data ?? null} />
          )}
          <PaintAction wall={wall} me={me.data ?? null} />
          {version !== null && <VersionHistory code={code} />}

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
