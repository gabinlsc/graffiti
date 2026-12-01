import { useState } from 'react';
import { useParams } from 'react-router';
import { useMe } from '../api/auth';
import { errorMessage } from '../api/client';
import { useProfile, useUpdateBio } from '../api/social';
import { GraffCards } from '../social/GraffCards';
import { Button, FormAlert } from '../ui/forms';

/** Profil public `/graffeur/:pseudo` : bio, murs peints et total des j'aime. */
export function ProfilePage() {
  const { pseudo = '' } = useParams();
  const profile = useProfile(pseudo);
  const me = useMe();
  const updateBio = useUpdateBio(pseudo);
  const [editing, setEditing] = useState<string | null>(null);
  const mine = me.data?.pseudo.toLowerCase() === pseudo.toLowerCase();

  if (profile.isPending)
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 animate-pulse px-4 py-8" aria-busy="true" />
    );
  if (profile.isError) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        <FormAlert tone="error">{errorMessage(profile.error)}</FormAlert>
      </main>
    );
  }
  const p = profile.data;
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
      <header className="mb-8 flex flex-wrap items-center gap-5">
        <span
          aria-hidden="true"
          className="flex size-20 items-center justify-center rounded-full bg-neon-magenta/20 font-tag text-4xl text-neon-magenta"
        >
          {p.pseudo.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="font-tag text-4xl text-neon-cyan">{p.pseudo}</h1>
          <p className="text-sm text-concrete-400">
            Membre depuis{' '}
            {new Date(p.memberSince).toLocaleDateString('fr-FR', {
              month: 'long',
              year: 'numeric',
            })}{' '}
            · {p.graffs.length} mur
            {p.graffs.length > 1 ? 's' : ''} peint{p.graffs.length > 1 ? 's' : ''} · ❤{' '}
            {p.totalLikes}
          </p>
          {editing === null ? (
            <p className="mt-2 max-w-2xl whitespace-pre-line">
              {p.bio ?? (mine ? 'Présente-toi en quelques mots.' : '')}{' '}
              {mine && (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(p.bio ?? '');
                  }}
                  className="text-sm text-neon-cyan hover:underline"
                >
                  Modifier
                </button>
              )}
            </p>
          ) : (
            <form
              className="mt-2 flex max-w-2xl flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                updateBio.mutate(editing, {
                  onSuccess: () => {
                    setEditing(null);
                  },
                });
              }}
            >
              <label htmlFor="bio" className="sr-only">
                Bio
              </label>
              <textarea
                id="bio"
                value={editing}
                maxLength={280}
                rows={3}
                onChange={(e) => {
                  setEditing(e.target.value);
                }}
                className="rounded-lg border border-concrete-700 bg-concrete-900 px-3 py-2"
              />
              {updateBio.isError && (
                <FormAlert tone="error">{errorMessage(updateBio.error)}</FormAlert>
              )}
              <div className="flex gap-2">
                <Button type="submit" disabled={updateBio.isPending}>
                  Enregistrer
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEditing(null);
                  }}
                >
                  Annuler
                </Button>
              </div>
            </form>
          )}
        </div>
      </header>
      {p.graffs.length === 0 ? (
        <p className="text-concrete-400">Aucun mur peint pour l’instant.</p>
      ) : (
        <GraffCards graffs={p.graffs} showAuthor={false} />
      )}
    </main>
  );
}
