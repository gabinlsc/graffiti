import { type LockRevokedReason, TAGS_MAX } from '@opengraffiti/shared';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMe } from '../api/auth';
import { useWallDetail } from '../api/building';
import { errorMessage } from '../api/client';
import { type SyncStatus } from '../drafts/draftSync';
import type { Recovery } from '../drafts/recovery';
import { useDraftSession } from '../drafts/useDraftSession';
import { Editor } from '../editor/Editor';
import { useWallLock } from '../editor/useWallLock';
import { publishWall } from '../api/locks';
import { Button, FormAlert, TextField } from '../ui/forms';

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

const SYNC_TEXT: Record<SyncStatus, { label: string; tone: string }> = {
  saved: { label: 'Enregistré', tone: 'text-neon-cyan' },
  dirty: { label: 'Modifications non enregistrées', tone: 'text-concrete-400' },
  saving: { label: 'Enregistrement…', tone: 'text-concrete-400' },
  offline: { label: 'Hors ligne — modifications en attente', tone: 'text-neon-yellow' },
  error: { label: 'Erreur d’enregistrement — nouvel essai bientôt', tone: 'text-neon-magenta' },
  stopped: { label: 'Enregistrement arrêté', tone: 'text-neon-magenta' },
};

const TAG_PATTERN = /^[\p{L}\p{N}_-]{2,24}$/u;

/** Dialogue de publication : titre, description et tags facultatifs. */
function PublishDialog({
  dialog,
  publishing,
  error,
  onPublish,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  publishing: boolean;
  error: string | null;
  onPublish: (form: { title: string; description: string; tags: string[] }) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const tagList = tags
    .split(/[,\s]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t !== '');
  const invalidTag = tagList.find((t) => !TAG_PATTERN.test(t));
  const tooMany = new Set(tagList).size > TAGS_MAX;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="publish-title"
      className="m-auto w-full max-w-md rounded-2xl border border-concrete-700 bg-concrete-950 p-6 text-concrete-100 backdrop:bg-black/70"
    >
      <form
        method="dialog"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (invalidTag !== undefined || tooMany) return;
          onPublish({ title, description, tags: [...new Set(tagList)] });
        }}
      >
        <h2 id="publish-title" className="font-tag text-2xl text-neon-cyan">
          Publier ce graff
        </h2>
        <p className="text-sm text-concrete-400">
          Il apparaîtra aussitôt dans le bâtiment, signé de ton pseudo. L’esquisse et les calques
          masqués ne sont pas publiés.
        </p>
        <TextField
          label="Titre (facultatif)"
          value={title}
          maxLength={60}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Description (facultative)
          <textarea
            value={description}
            maxLength={280}
            rows={3}
            onChange={(e) => {
              setDescription(e.target.value);
            }}
            className="rounded-lg border border-concrete-700 bg-concrete-900 px-3 py-2 font-normal outline-none focus:border-neon-cyan"
          />
        </label>
        <TextField
          label="Tags (facultatifs, 5 au plus)"
          value={tags}
          placeholder="néon, lettrage, friche"
          error={
            invalidTag !== undefined
              ? `Tag invalide : « ${invalidTag} »`
              : tooMany
                ? `${String(TAGS_MAX)} tags au plus.`
                : undefined
          }
          onChange={(e) => {
            setTags(e.target.value);
          }}
        />
        {error !== null && <FormAlert tone="error">{error}</FormAlert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            Continuer à peindre
          </Button>
          <Button type="submit" disabled={publishing}>
            {publishing ? 'Publication…' : 'Publier'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

function RecoveryBanner({
  recovery,
  onAccept,
  onDismiss,
}: {
  recovery: Recovery;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  if (recovery.kind === 'none') return null;
  const text =
    recovery.kind === 'append'
      ? `${String(recovery.extra.length)} trait${recovery.extra.length > 1 ? 's' : ''} non enregistré${recovery.extra.length > 1 ? 's' : ''} retrouvé${recovery.extra.length > 1 ? 's' : ''} sur cet appareil.`
      : 'Une version de ce mur différente de celle enregistrée a été retrouvée sur cet appareil.';
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 border-b border-neon-yellow/40 bg-neon-yellow/10 px-4 py-2 text-sm"
    >
      <span>{text}</span>
      <Button onClick={onAccept}>
        {recovery.kind === 'append' ? 'Récupérer' : 'Utiliser cette version'}
      </Button>
      <Button variant="ghost" onClick={onDismiss}>
        Ignorer
      </Button>
    </div>
  );
}

/** Atelier d'un mur réservé : tient le verrou et enregistre le brouillon tant que la page est ouverte. */
function Workshop({ code, userId }: { code: string; userId: string }) {
  const navigate = useNavigate();
  const wall = useWallDetail(code);
  const { phase, takeover, release, revoke } = useWallLock(code);
  const grant = phase.kind === 'held' ? phase.grant : null;
  const session = useDraftSession(wall.data?.wall, grant, userId, () => {
    revoke('takeover');
  });
  const { stop } = session;
  const dialog = useRef<HTMLDialogElement>(null);
  const publishDialog = useRef<HTMLDialogElement>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const onPublish = async (form: { title: string; description: string; tags: string[] }) => {
    if (grant === null) return;
    setPublishing(true);
    setPublishError(null);
    try {
      // Le serveur publie le brouillon enregistré : il doit être parfaitement à jour.
      await session.flush();
      if (!session.isSynced())
        throw new Error(
          'Enregistrement impossible pour l’instant : vérifie ta connexion et réessaie.',
        );
      await publishWall(code, { token: grant.token, version: grant.version, ...form });
      await session.finish();
      publishDialog.current?.close();
      void navigate(`/mur/${code}`);
    } catch (error) {
      setPublishError(error instanceof Error ? error.message : 'Publication impossible.');
    } finally {
      setPublishing(false);
    }
  };

  // Verrou perdu : plus d'enregistrement possible, le travail reste sur l'appareil.
  const lost = phase.kind === 'revoked';
  useEffect(() => {
    if (lost) void stop();
  }, [lost, stop]);

  const confirmRelease = async () => {
    try {
      // Le brouillon abandonné reste consultable 24 h : on l'enregistre une dernière fois.
      await session.flush();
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
          En le reprenant ici, l’autre onglet passera en lecture seule. Ce qu’il n’avait pas encore
          enregistré te sera proposé ici.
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
        <p className="max-w-md text-center text-sm text-concrete-400">
          Ce qui n’avait pas été enregistré est gardé sur cet appareil et te sera proposé à la
          réouverture du mur.
        </p>
        <Link to={`/mur/${code}`} className="text-neon-cyan hover:underline">
          Voir le mur
        </Link>
      </Shell>
    );
  }

  const target = wall.data?.wall;
  const sync = SYNC_TEXT[session.status];
  return (
    <Shell
      code={code}
      bare
      actions={
        <>
          <span role="status" aria-live="polite" className={`text-sm max-sm:hidden ${sync.tone}`}>
            {sync.label}
          </span>
          <span className="rounded-lg bg-neon-cyan/10 px-3 py-1.5 text-sm text-neon-cyan">
            {phase.grant.resumed ? 'Mur repris' : 'Mur réservé'}
          </span>
          <Button variant="ghost" onClick={() => dialog.current?.showModal()}>
            Abandonner
          </Button>
          <Button
            disabled={session.doc === null || session.doc.strokes.length === 0}
            onClick={() => publishDialog.current?.showModal()}
          >
            Publier
          </Button>
        </>
      }
    >
      <PublishDialog
        dialog={publishDialog}
        publishing={publishing}
        error={publishError}
        onPublish={(form) => void onPublish(form)}
      />
      {phase.secondsLeft !== null && (
        <div className="p-2">
          <FormAlert tone="error">
            Connexion fragile : ta réservation expire dans {phase.secondsLeft} s si le réseau ne
            revient pas. Ton mur restera tout de même réservé 30 minutes.
          </FormAlert>
        </div>
      )}
      <RecoveryBanner
        recovery={session.recovery}
        onAccept={() => void session.acceptRecovery()}
        onDismiss={session.dismissRecovery}
      />
      {session.loadError !== null ? (
        <div className="m-auto max-w-md p-4">
          <FormAlert tone="error">
            Impossible de charger ton brouillon : {session.loadError}
          </FormAlert>
        </div>
      ) : target === undefined || session.doc === null ? (
        <p className="m-auto animate-pulse text-concrete-400">Préparation de la toile…</p>
      ) : (
        <Editor doc={session.doc} wall={target} readOnly={false} onChange={session.noteChange} />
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
  return <Workshop code={code} userId={me.data.id} />;
}
