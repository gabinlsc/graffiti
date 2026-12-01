import { type MyDraft, decodeStrokes, floorName } from '@opengraffiti/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useMe } from '../api/auth';
import { errorMessage } from '../api/client';
import { draftApi, useMyDrafts } from '../api/drafts';
import { download, exportPng } from '../editor/renderWorker';
import { formatSince } from '../world/format';
import { FormAlert } from '../ui/forms';

function remaining(iso: string): string {
  const hours = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 3_600_000));
  return hours < 1 ? 'moins d’une heure' : `${String(hours)} h`;
}

function DraftRow({ draft }: { draft: MyDraft }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onExport = async () => {
    setBusy(true);
    setError(null);
    try {
      const strokes = decodeStrokes(await draftApi.strokesById(draft.id));
      download(
        await exportPng(draft.canvasW, draft.canvasH, draft.layers, strokes),
        `${draft.wallCode}-brouillon.png`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-concrete-700 bg-concrete-900/70 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-mono text-sm">{draft.wallCode}</h2>
        <span
          className={`text-xs ${draft.status === 'ACTIVE' ? 'text-neon-cyan' : 'text-neon-yellow'}`}
        >
          {draft.status === 'ACTIVE'
            ? 'En cours'
            : `Abandonné — supprimé dans ${remaining(draft.expiresAt ?? new Date().toISOString())}`}
        </span>
      </div>
      <p className="text-sm text-concrete-400">
        {floorName(draft.floorIndex)} · {draft.strokeCount} trait{draft.strokeCount > 1 ? 's' : ''}{' '}
        · modifié {formatSince(draft.updatedAt, new Date())}
      </p>
      {error !== null && <FormAlert tone="error">{error}</FormAlert>}
      <div className="flex flex-wrap gap-2">
        {draft.status === 'ACTIVE' && (
          <Link
            to={`/mur/${draft.wallCode}/peindre`}
            className="rounded-lg bg-neon-magenta px-3 py-1.5 text-sm font-semibold text-concrete-950"
          >
            Reprendre
          </Link>
        )}
        <button
          type="button"
          disabled={busy || draft.strokeCount === 0}
          onClick={() => void onExport()}
          className="rounded-lg border border-concrete-700 px-3 py-1.5 text-sm hover:border-neon-cyan disabled:opacity-40"
        >
          {busy ? 'Export…' : 'Exporter en PNG'}
        </button>
        <Link
          to={`/mur/${draft.wallCode}`}
          className="px-3 py-1.5 text-sm text-concrete-400 hover:text-neon-cyan"
        >
          Voir le mur
        </Link>
      </div>
    </li>
  );
}

/** « Mes brouillons » : peintures en cours et brouillons abandonnés encore conservés (24 h). */
export function MyDraftsPage() {
  const me = useMe();
  const drafts = useMyDrafts(me.data !== null && me.data !== undefined);

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <h1 className="mb-6 font-tag text-4xl text-neon-cyan">Mes brouillons</h1>
      {me.data === null && (
        <p>
          <Link to="/connexion?retour=/mes-brouillons" className="text-neon-cyan hover:underline">
            Connecte-toi
          </Link>{' '}
          pour voir tes brouillons.
        </p>
      )}
      {drafts.isPending && me.data !== null && (
        <div className="h-24 animate-pulse rounded-xl bg-concrete-900" />
      )}
      {drafts.isError && <FormAlert tone="error">{errorMessage(drafts.error)}</FormAlert>}
      {drafts.data?.drafts.length === 0 && (
        <p className="text-concrete-400">
          Aucun brouillon pour l’instant.{' '}
          <Link to="/batiment" className="text-neon-cyan hover:underline">
            Trouve un mur libre
          </Link>{' '}
          et commence à peindre.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {drafts.data?.drafts.map((draft) => (
          <DraftRow key={draft.id} draft={draft} />
        ))}
      </ul>
    </main>
  );
}
