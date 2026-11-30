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

## Le bâtiment

### Génération procédurale

`apps/server/src/modules/building/generator` est un module pur, sans base ni réseau :
`generateBuilding(seed)` renvoie le bâtiment complet, toujours identique pour une même graine
(PRNG mulberry32 à opérations entières, sous-flux indépendant par étage, sortie arrondie au mm).

- 15 niveaux : sous-sol (`FS1`), rez-de-chaussée (`F00`), étages `F01`…`F12`, toit (`F13`).
- Étage courant : couloir central est-ouest (`Z01`), cage d'escalier et gaine d'ascenseur
  alignées à l'ouest (`Z02`), 6 à 10 salles réparties au nord et au sud (`Z03`…), façade (`Z00`).
- Toit : murets, édicule de sortie d'escalier, cheminées, château d'eau.
- Environ 1 100 murs peignables selon la graine (40 à 72 intérieurs par étage, ~270 extérieurs).

Le générateur décrit des **murs physiques** (volume aligné sur un axe, percé de portes et de
fenêtres). On en déduit :

1. le **décor plein** (`structure`) : morceaux de mur, linteaux, allèges, dalles, volumes ;
2. les **faces peignables** : chaque côté de chaque mur est découpé aux ouvertures et aux
   limites de zones, chaque morceau est attribué à la zone sondée 5 cm devant lui, les morceaux
   contigus sont fusionnés, les trop étroits (< 1 m) ignorés, les trop larges (> 14 m) découpés.

Une toile est donc toujours posée exactement sur une surface réelle, et deux toiles ne se
superposent jamais (vérifié par test).

Codes : `B1-F07-Z03-W12`. Dans une zone, les murs sont numérotés par hauteur puis en tournant
autour du centre de la zone.

### Seed et lecture

- `pnpm db:seed` (dev) ou `node dist/seed.js` (prod) insère le bâtiment de `BUILDING_SEED`.
  Idempotent ; ne supprime jamais rien ; ne modifie jamais un mur peint, réservé ou publié ;
  refuse de changer la graine d'un bâtiment existant.
- Seuls les murs peignables sont en base. Le décor se recalcule depuis la graine au premier
  accès, puis reste en mémoire.
- `GET /api/v1/buildings/:id` (id ou slug) : résumé et compteurs par étage.
- `GET /api/v1/buildings/:id/floors/:index` : zones, décor et murs avec leur statut d'affichage
  (`free`, `in_progress`, `published`), l'auteur du verrou et la version publiée.

## Conventions transverses

- Toutes les routes REST sont sous `/api/v1`.
- Toute erreur a la forme `{ "error": { "code", "message", "details" } }` ; les codes sont
  définis dans `packages/shared/src/errors.ts`.
- Les variables d'environnement sont validées par Zod au démarrage : une variable manquante
  ou invalide empêche le serveur de démarrer.
- Les réponses de l'API sont revalidées côté front avec les mêmes schémas.
- Les en-têtes `cookie`, `authorization` et `set-cookie` sont masqués dans les logs.
