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

## Base de données

- **MariaDB 11** via **Prisma 7** et l'adaptateur `@prisma/adapter-mariadb` (pilote `mariadb`).
  Le client est généré dans `apps/server/src/generated/prisma` (non versionné, régénéré à
  l'installation et avant chaque tâche Turborepo).
- Tables et colonnes en `snake_case` (`wall_locks.lease_expires_at`…) pour que le SQL brut du
  système de verrou reste lisible ; les modèles Prisma restent en `camelCase`.
- Horodatages en `DATETIME(3)` (milliseconde), toujours en UTC.
- Un seul verrou par mur est garanti par la clé primaire `wall_locks.wall_id`.
- Identifiants de session et jetons envoyés par email stockés sous forme d'empreinte SHA-256.
- `audit_logs` n'a volontairement aucune clé étrangère : le journal survit aux suppressions.
- Le serveur refuse de démarrer si la base ne répond pas ; `/api/v1/health` renvoie
  `status: "degraded"` si elle tombe ensuite.

### Suppressions en cascade

| Supprimé        | Effet                                                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Utilisateur     | Sessions, jetons, verrous, brouillons, likes, signalements supprimés. Refusé s'il a des graffs publiés (anonymisation à faire d'abord). |
| Graff (version) | Likes et signalements supprimés ; le mur perd sa version courante (`NULL`).                                                             |
| Mur             | Verrou, brouillons et versions supprimés.                                                                                               |

## Conventions transverses

- Toutes les routes REST sont sous `/api/v1`.
- Toute erreur a la forme `{ "error": { "code", "message", "details" } }` ; les codes sont
  définis dans `packages/shared/src/errors.ts`.
- Les variables d'environnement sont validées par Zod au démarrage : une variable manquante
  ou invalide empêche le serveur de démarrer.
- Les réponses de l'API sont revalidées côté front avec les mêmes schémas.
- Les en-têtes `cookie`, `authorization` et `set-cookie` sont masqués dans les logs.
