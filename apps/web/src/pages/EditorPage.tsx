import type { LockRevokedReason } from '@opengraffiti/shared';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMe } from '../api/auth';
import { useWallDetail } from '../api/building';
import { errorMessage } from '../api/client';
import { Editor } from '../editor/Editor';
import { useWallLock } from '../editor/useWallLock';
import { Button, FormAlert } from '../ui/forms';

const REVOKED_TEXT: Record<LockRevokedReason, string> = {
  takeover:
    'Tu as repris ce mur dans un autre onglet ou appareil. Cet onglet passe en lecture seule.',
  expired:
    'Ta réservation a expiré faute de connexion. Le mur a pu être pris par quelqu’un d’autre.',
  admin: 'Un administrateur a libéré ce mur.',
  released: 'Tu as abandonné ce mur.',
  banned: 'Ton compte a été suspendu.',
};

function Shell({
  code,
  children,
  actions,
  bare = false,
}: {
  code: string;
  children: ReactNode;
  actions?: ReactNode;
  /** Sans marges : l'éditeur occupe tout l'espace sous la barre. */
  bare?: boolean;
}) {
  return (
    <main className="flex h-dvh flex-col bg-concrete-950">
      <header className="flex items-center justify-between gap-3 border-b border-concrete-700 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link to={`/mur/${code}`} className="text-sm text-concrete-400 hover:text-neon-cyan">
            ← Retour au bâtiment
          </Link>
          <span className="font-mono text-xs text-concrete-400">{code}</span>
        </div>
        <div className="flex items-center gap-2">{actions}</div>
      </header>
      {bare ? (
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 p-4">{children}</div>
      )}
    </main>
  );
}

/** Atelier d'un mur réservé : tient le verrou tant que la page est ouverte. */
function Workshop({ code }: { code: string }) {
  const navigate = useNavigate();
  const wall = useWallDetail(code);
  const { phase, takeover, release } = useWallLock(code);
  const dialog = useRef<HTMLDialogElement>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const dirty = useRef(false);
  const markDirty = useCallback(() => {
    dirty.current = true;
  }, []);

  // Tant que la peinture n'est pas enregistrée, on prévient avant de quitter la page.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  const confirmRelease = async () => {
    try {
      await release();
      dialog.current?.close();
      void navigate(`/mur/${code}`);
    } catch (error) {
      setReleaseError(errorMessage(error));
    }
  };

  if (phase.kind === 'acquiring') {
    return (
      <Shell code={code}>
        <p className="animate-pulse font-tag text-2xl text-neon-cyan">Réservation du mur…</p>
      </Shell>
    );
  }
  if (phase.kind === 'elsewhere') {
    return (
      <Shell code={code}>
        <FormAlert tone="error">Ce mur est déjà ouvert dans un autre onglet ou appareil.</FormAlert>
        <p className="max-w-md text-center text-concrete-400">
          En le reprenant ici, l’autre onglet passera en lecture seule. Ce qu’il n’a pas encore
          enregistré pourra être perdu.
        </p>
        <Button onClick={takeover}>Reprendre ici</Button>
      </Shell>
    );
  }
  if (phase.kind === 'refused') {
    return (
      <Shell code={code}>
        <FormAlert tone="error">{phase.message}</FormAlert>
        <Link to={`/mur/${code}`} className="text-neon-cyan hover:underline">
          Voir le mur
        </Link>
      </Shell>
    );
  }
  if (phase.kind === 'revoked' || phase.kind === 'released') {
    return (
      <Shell code={code}>
        <FormAlert tone="error">
          {REVOKED_TEXT[phase.kind === 'released' ? 'released' : phase.reason]}
        </FormAlert>
        <Link to={`/mur/${code}`} className="text-neon-cyan hover:underline">
          Voir le mur
        </Link>
      </Shell>
    );
  }

  const target = wall.data?.wall;
  return (
    <Shell
      code={code}
      bare
      actions={
        <>
          <span
            role="status"
            className="rounded-lg bg-neon-cyan/10 px-3 py-1.5 text-sm text-neon-cyan"
          >
            {phase.grant.resumed ? 'Mur repris' : 'Mur réservé'}
          </span>
          <Button variant="ghost" onClick={() => dialog.current?.showModal()}>
            Abandonner
          </Button>
        </>
      }
    >
      {phase.secondsLeft !== null && (
        <div className="p-2">
          <FormAlert tone="error">
            Connexion fragile : ta réservation expire dans {phase.secondsLeft} s si le réseau ne
            revient pas. Ton mur restera tout de même réservé 30 minutes.
          </FormAlert>
        </div>
      )}
      {target === undefined ? (
        <p className="m-auto animate-pulse text-concrete-400">Préparation de la toile…</p>
      ) : (
        <Editor wall={target} readOnly={false} onStroke={markDirty} />
      )}

      <dialog
        ref={dialog}
        className="m-auto max-w-sm rounded-2xl border border-concrete-700 bg-concrete-950 p-6 text-concrete-100 backdrop:bg-black/70"
      >
        <h2 className="mb-3 font-tag text-2xl text-neon-magenta">Abandonner ce mur ?</h2>
        <p className="mb-4 text-sm text-concrete-400">
          Le mur redeviendra libre pour tout le monde. Ton brouillon restera consultable 24 heures
          dans ton profil.
        </p>
        {releaseError !== null && <FormAlert tone="error">{releaseError}</FormAlert>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            Continuer à peindre
          </Button>
          <Button onClick={() => void confirmRelease()}>Abandonner</Button>
        </div>
      </dialog>
    </Shell>
  );
}

/** `/mur/:code/peindre` : exige un compte vérifié, puis ouvre l'atelier. */
export function EditorPage() {
  const { code = '' } = useParams();
  const me = useMe();

  if (me.isPending) {
    return (
      <Shell code={code}>
        <p className="animate-pulse text-concrete-400">Chargement…</p>
      </Shell>
    );
  }
  if (me.data === null || me.data === undefined) {
    return (
      <Shell code={code}>
        <FormAlert tone="error">Connecte-toi pour peindre ce mur.</FormAlert>
        <Link
          to={`/connexion?retour=/mur/${code}/peindre`}
          className="text-neon-cyan hover:underline"
        >
          Se connecter
        </Link>
      </Shell>
    );
  }
  if (!me.data.emailVerified) {
    return (
      <Shell code={code}>
        <FormAlert tone="error">
          Confirme ton adresse email pour pouvoir peindre (le lien est dans ta boîte mail).
        </FormAlert>
      </Shell>
    );
  }
  return <Workshop code={code} />;
}
