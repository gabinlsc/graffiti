import { APP_NAME } from '@opengraffiti/shared';
import { Link, Outlet } from 'react-router';
import { useLogout, useMe, useResendVerification } from '../api/auth';

function AccountMenu() {
  const me = useMe();
  const logout = useLogout();

  if (me.isPending) return <span className="text-sm text-concrete-400">…</span>;
  if (me.data === null || me.data === undefined) {
    return (
      <nav aria-label="Compte" className="flex items-center gap-3 text-sm">
        <Link to="/connexion" className="hover:text-neon-cyan">
          Connexion
        </Link>
        <Link
          to="/inscription"
          className="rounded-lg bg-neon-magenta px-3 py-1.5 font-semibold text-concrete-950"
        >
          Inscription
        </Link>
      </nav>
    );
  }
  return (
    <nav aria-label="Compte" className="flex items-center gap-3 text-sm">
      <Link to="/mes-brouillons" className="hover:text-neon-cyan">
        Mes brouillons
      </Link>
      <span className="text-concrete-100">{me.data.pseudo}</span>
      <button
        type="button"
        onClick={() => {
          logout.mutate();
        }}
        className="text-concrete-400 hover:text-neon-cyan"
      >
        Déconnexion
      </button>
    </nav>
  );
}

function VerifyBanner() {
  const me = useMe();
  const resend = useResendVerification();
  if (me.data === null || me.data === undefined || me.data.emailVerified) return null;
  return (
    <div
      role="status"
      className="border-b border-neon-yellow/40 bg-neon-yellow/10 px-4 py-2 text-center text-sm"
    >
      Confirme ton adresse email pour pouvoir peindre.{' '}
      {resend.isSuccess ? (
        <span className="text-concrete-400">Nouveau lien envoyé.</span>
      ) : (
        <button
          type="button"
          disabled={resend.isPending}
          onClick={() => {
            resend.mutate();
          }}
          className="font-semibold text-neon-yellow underline"
        >
          Renvoyer le lien
        </button>
      )}
    </div>
  );
}

export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <VerifyBanner />
      <header className="flex items-center justify-between px-4 py-3">
        <Link to="/" className="font-tag text-xl text-neon-cyan">
          {APP_NAME}
        </Link>
        <AccountMenu />
      </header>
      <Outlet />
    </div>
  );
}
