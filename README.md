# OpenGraffiti

Un immense bâtiment virtuel à étages, entièrement graffable : chaque mur est une toile que l'on
réserve, peint depuis son navigateur, puis publie pour tous les visiteurs.

## Prérequis

- Node.js 22 LTS (`>= 22.12`)
- pnpm 10 (`corepack enable` suffit)
- Docker (pour MariaDB en local) ou un MariaDB 11 déjà installé

## Démarrage

```bash
pnpm install
cp .env.example .env
pnpm db:up        # MariaDB de développement (Docker)
pnpm db:migrate   # applique les migrations
pnpm db:seed      # génère le bâtiment (idempotent)
pnpm dev
```

- Front : <http://localhost:5173>
- API : <http://127.0.0.1:3000/api/v1/health> (aussi accessible via le proxy du front)

## Scripts

| Commande         | Effet                                                    |
| ---------------- | -------------------------------------------------------- |
| `pnpm dev`       | Lance le front (Vite) et l'API (Fastify) en parallèle    |
| `pnpm build`     | Produit `apps/web/dist` (statique) et `apps/server/dist` |
| `pnpm lint`      | ESLint sur tout le monorepo                              |
| `pnpm typecheck` | Vérification TypeScript stricte                          |
| `pnpm test`      | Tests Vitest                                             |
| `pnpm format`    | Formatage Prettier                                       |

## Comptes en développement

Avec `MAIL_TRANSPORT=console`, les emails (vérification, mot de passe oublié) s'affichent dans
le terminal de `pnpm dev` : il suffit d'ouvrir le lien affiché.

Donner un rôle à un compte (par exemple le premier administrateur) :

```bash
pnpm --filter server exec tsx --env-file=../../.env src/cli/set-role.ts <pseudo> ADMIN
```

En production : `node dist/set-role.js <pseudo> ADMIN` depuis `apps/server`. Ensuite, les
administrateurs attribuent les rôles depuis la page `/moderation`.

## Organisation

```
apps/web         Front Vite + React 19 (+ scène 3D à venir)
apps/server      API Fastify 5 (+ temps réel Socket.IO à venir)
packages/shared  Types, schémas Zod, constantes et codec des traits partagés front/back
packages/brush-engine  Moteur de pinceaux déterministe (sans DOM), front et serveur
docs/            Architecture, verrouillage, décisions, déploiement
```

Voir [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) et [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Contribution

- Branches `feature/…`, `fix/…`, `chore/…` depuis `main`, fusion en squash.
- Messages au format Conventional Commits, en français.
- Modifier le schéma : éditer `apps/server/prisma/schema.prisma` puis
  `pnpm --filter server db:migrate:dev --name <nom>`.
- Le hook `pre-commit` lance ESLint et Prettier sur les fichiers indexés.

## Mise en production

Voir [docs/DEPLOY.md](docs/DEPLOY.md) : un VPS, une commande (`infra/deploy/deploy.sh`).
