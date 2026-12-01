import { type ComponentType, Suspense, lazy } from 'react';
import type { RouteObject } from 'react-router';
import { BuildingPage } from '../pages/BuildingPage';
import { ExplorePage } from '../pages/ExplorePage';
import { HomePage } from '../pages/HomePage';
import { ProfilePage } from '../pages/ProfilePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { ForgotPasswordPage } from '../pages/account/ForgotPasswordPage';
import { LoginPage } from '../pages/account/LoginPage';
import { RegisterPage } from '../pages/account/RegisterPage';
import { ResetPasswordPage } from '../pages/account/ResetPasswordPage';
import { VerifyEmailPage } from '../pages/account/VerifyEmailPage';
import { Layout } from './Layout';

/** Page chargée à la demande : l'éditeur et l'espace de modération ne pèsent pas sur l'accueil. */
function deferred(load: () => Promise<ComponentType>) {
  const Page = lazy(async () => ({ default: await load() }));
  return (
    <Suspense
      fallback={
        <p className="flex min-h-dvh items-center justify-center font-tag text-2xl text-neon-cyan">
          Chargement…
        </p>
      }
    >
      <Page />
    </Suspense>
  );
}

const editor = deferred(async () => (await import('../pages/EditorPage')).EditorPage);
const moderation = deferred(async () => (await import('../pages/ModerationPage')).ModerationPage);
const drafts = deferred(async () => (await import('../pages/MyDraftsPage')).MyDraftsPage);

/** Toutes les URL publiques sont en français. */
export const routes: RouteObject[] = [
  // Le bâtiment occupe tout l'écran, avec sa propre interface.
  { path: '/batiment', element: <BuildingPage /> },
  { path: '/batiment/etage/:index', element: <BuildingPage /> },
  { path: '/mur/:code', element: <BuildingPage /> },
  { path: '/mur/:code/peindre', element: editor },
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/connexion', element: <LoginPage /> },
      { path: '/inscription', element: <RegisterPage /> },
      { path: '/verifier-email', element: <VerifyEmailPage /> },
      { path: '/mot-de-passe-oublie', element: <ForgotPasswordPage /> },
      { path: '/reinitialiser-mot-de-passe', element: <ResetPasswordPage /> },
      { path: '/mes-brouillons', element: drafts },
      { path: '/explorer', element: <ExplorePage /> },
      { path: '/graffeur/:pseudo', element: <ProfilePage /> },
      { path: '/moderation', element: moderation },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
