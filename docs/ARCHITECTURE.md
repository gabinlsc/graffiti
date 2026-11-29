# Architecture

## Vue d'ensemble

```
Navigateur ──HTTPS──► Nginx ──► fichiers statiques (apps/web/dist)
                         ├────► /api/*        ──► Node (Fastify)
                         ├────► /socket.io/*  ──► Node (Socket.IO)
                         └────► /media/*      ──► dossier storage/
```

Le front et l'API partagent la même origine, en production (Nginx) comme en développement
(proxy Vite). Les cookies de session restent donc `SameSite=Lax` sans configuration CORS.

## Monorepo

- **pnpm workspaces + Turborepo** : `turbo run <tâche>` orchestre `dev`, `build`, `lint`,
  `typecheck` et `test` dans chaque paquet, avec cache.
- **`packages/shared`** : schémas Zod, types et constantes utilisés des deux côtés. Livré en
  TypeScript source (pas d'étape de build) ; Vite et tsup l'intègrent directement.
- **`apps/server`** : Fastify 5. `buildApp()` construit l'instance sans l'écouter, ce qui permet
  de la tester avec `fastify.inject`. Le build tsup produit un unique `dist/index.js`.
- **`apps/web`** : Vite + React 19, Tailwind CSS v4, TanStack Query pour les données serveur.

## Conventions transverses

- Toutes les routes REST sont sous `/api/v1`.
- Toute erreur a la forme `{ "error": { "code", "message", "details" } }` ; les codes sont
  définis dans `packages/shared/src/errors.ts`.
- Les variables d'environnement sont validées par Zod au démarrage : une variable manquante
  ou invalide empêche le serveur de démarrer.
- Les réponses de l'API sont revalidées côté front avec les mêmes schémas.
- Les en-têtes `cookie`, `authorization` et `set-cookie` sont masqués dans les logs.
