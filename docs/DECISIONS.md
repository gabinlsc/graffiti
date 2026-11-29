# Journal des décisions

| Date       | Décision                                                                  | Raison                                                                                                        |
| ---------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 2026-11-29 | TypeScript 6.0 plutôt que 7.0                                             | typescript-eslint ne prend pas encore en charge TypeScript 7 (`<6.1`).                                        |
| 2026-11-29 | `packages/shared` exporté en TypeScript source, sans build                | Pas de compilation intermédiaire à maintenir ; Vite, tsx, Vitest et tsup lisent le source directement.        |
| 2026-11-29 | Serveur bundlé avec tsup, paquets `@opengraffiti/*` inclus dans le bundle | Le dossier `dist` du serveur est autonome vis-à-vis du monorepo, seules les dépendances npm restent externes. |
| 2026-11-29 | Résolution de modules `Bundler` partout                                   | Tout le code passe par un bundler (Vite, tsup) ou par tsx ; évite les extensions obligatoires côté front.     |
| 2026-11-29 | Polices auto-hébergées via Fontsource (Rubik Spray Paint, Inter)          | Licence SIL OFL vérifiée, aucune requête vers un domaine tiers, compatible avec une CSP stricte.              |
| 2026-11-29 | Front et API sur la même origine (proxy Vite en dev, Nginx en prod)       | Cookies `SameSite=Lax` sans CORS, vérification `Origin` simple.                                               |
| 2026-11-29 | CI GitHub Actions dès la phase 1 (format, lint, typecheck, tests, build)  | Chaque PR est vérifiée automatiquement ; les tests d'intégration MariaDB s'y ajouteront en phase 2.           |
