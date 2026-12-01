import { useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../api/client';
import { randomFreeWall, useExplore } from '../api/social';
import { GraffCards } from '../social/GraffCards';
import { Button, FormAlert } from '../ui/forms';

/** Bouton « Trouve-moi un mur » : un mur libre au hasard, où l'on est téléporté. */
export function FindWallButton() {
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const wall = await randomFreeWall();
      if (wall === null) setMessage('Tous les murs sont peints ou en cours. Reviens bientôt !');
      else void navigate(`/mur/${wall.wallCode}`);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <Button onClick={() => void go()} disabled={busy}>
        {busy ? 'Recherche…' : 'Trouve-moi un mur'}
      </Button>
      {message !== null && <p className="text-sm text-neon-yellow">{message}</p>}
    </div>
  );
}

export function ExplorePage() {
  const [tab, setTab] = useState<'latest' | 'top'>('latest');
  const list = useExplore(tab);
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-tag text-4xl text-neon-cyan">Explorer</h1>
        <FindWallButton />
      </div>
      <div role="tablist" aria-label="Classements" className="mb-4 flex gap-2">
        {(
          [
            ['latest', 'Derniers graffs'],
            ['top', 'Les plus aimés de la semaine'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
            }}
            className="rounded-lg border border-concrete-700 px-3 py-1.5 text-sm hover:border-neon-cyan aria-selected:border-neon-cyan aria-selected:text-neon-cyan"
          >
            {label}
          </button>
        ))}
      </div>
      {list.isPending && <div className="h-48 animate-pulse rounded-xl bg-concrete-900" />}
      {list.isError && <FormAlert tone="error">{errorMessage(list.error)}</FormAlert>}
      {list.data?.graffs.length === 0 && (
        <p className="text-concrete-400">
          {tab === 'latest'
            ? 'Aucun graff publié pour l’instant : à toi de jouer !'
            : 'Aucun j’aime cette semaine pour l’instant.'}
        </p>
      )}
      {list.data !== undefined && <GraffCards graffs={list.data.graffs} />}
    </main>
  );
}
