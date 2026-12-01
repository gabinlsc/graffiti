import type { RouteObject } from 'react-router';
import { BuildingPage } from '../pages/BuildingPage';
import { EditorPage } from '../pages/EditorPage';
import { ExplorePage } from '../pages/ExplorePage';
import { HomePage } from '../pages/HomePage';
import { ProfilePage } from '../pages/ProfilePage';
import { ModerationPage } from '../pages/ModerationPage';
import { MyDraftsPage } from '../pages/MyDraftsPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { ForgotPasswordPage } from '../pages/account/ForgotPasswordPage';
import { LoginPage } from '../pages/account/LoginPage';
import { RegisterPage } from '../pages/account/RegisterPage';
import { ResetPasswordPage } from '../pages/account/ResetPasswordPage';
import { VerifyEmailPage } from '../pages/account/VerifyEmailPage';
import { Layout } from './Layout';

/** Toutes les URL publiques sont en français. */
export const routes: RouteObject[] = [
  // Le bâtiment occupe tout l'écran, avec sa propre interface.
  { path: '/batiment', element: <BuildingPage /> },
  { path: '/batiment/etage/:index', element: <BuildingPage /> },
  { path: '/mur/:code', element: <BuildingPage /> },
  { path: '/mur/:code/peindre', element: <EditorPage /> },
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/connexion', element: <LoginPage /> },
      { path: '/inscription', element: <RegisterPage /> },
      { path: '/verifier-email', element: <VerifyEmailPage /> },
      { path: '/mot-de-passe-oublie', element: <ForgotPasswordPage /> },
      { path: '/reinitialiser-mot-de-passe', element: <ResetPasswordPage /> },
      { path: '/mes-brouillons', element: <MyDraftsPage /> },
      { path: '/explorer', element: <ExplorePage /> },
      { path: '/graffeur/:pseudo', element: <ProfilePage /> },
      { path: '/moderation', element: <ModerationPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
