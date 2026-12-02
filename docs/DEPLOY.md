# Déploiement

OpenGraffiti tourne sur un seul VPS : Nginx (HTTPS, fichiers du front, images des graffs),
un service Node (API et temps réel), MariaDB, et une sauvegarde quotidienne. Tout se pilote
depuis ton PC avec `infra/deploy/deploy.sh`.

```
Navigateur ──HTTPS──▶ Nginx ─┬─ /assets, /            → apps/web/dist (fichiers statiques)
                             ├─ /media/graffs/…webp   → /var/lib/opengraffiti/storage
                             ├─ /api, /socket.io, /mur/:code → Node 127.0.0.1:3000
                             └─ /media/… (autre)      → 404 (brouillons jamais exposés)
Node ──▶ MariaDB (localhost) · stockage /var/lib/opengraffiti/storage
```

## Prérequis

- Un VPS **Debian 12** ou **Ubuntu 24.04**, avec 2 Go de mémoire au moins (compilation du front).
- Un accès SSH par clé, en `root` ou avec un compte autorisé à utiliser `sudo`.
- Le DNS de `opengraffiti.glsc.fr` (enregistrement A, et AAAA si le VPS a de l'IPv6) qui pointe
  vers le VPS, ports 80 et 443 ouverts.
- Sur ton PC : Git, Bash, `ssh`, `scp`, `tar`, et pnpm pour les vérifications. Sous Windows,
  Git Bash suffit.

## Serveur déjà utilisé par d'autres sites

La préparation et le déploiement cohabitent avec l'existant : seul le site Nginx
`opengraffiti` est ajouté (le site `default` et les autres ne sont pas touchés), les noms
internes Nginx sont préfixés `opengraffiti_`, et le port local de Node est le premier libre à
partir de 3000 (inscrit dans `PORT`, que Nginx suit automatiquement). MariaDB est installée
si besoin, avec une base et un compte dédiés ; un serveur MySQL (et non MariaDB) déjà présent
n'est pas pris en charge.

## Première mise en ligne

1. Copier la configuration et la compléter :

   ```bash
   cp infra/deploy/deploy.env.example infra/deploy/deploy.env
   ```

   `DEPLOY_HOST` (par exemple `debian@203.0.113.10`), `DEPLOY_DOMAIN`, `DEPLOY_EMAIL`
   (contact Let's Encrypt). Ce fichier est ignoré par Git.

2. Préparer le VPS et déployer :

   ```bash
   infra/deploy/deploy.sh --provision
   ```

   La préparation installe Nginx, MariaDB, Node.js 22 et Certbot, crée le compte système
   `opengraffiti`, la base et son mot de passe aléatoire, la configuration
   `/etc/opengraffiti/opengraffiti.env`, et obtient le certificat HTTPS. Elle peut être relancée
   sans risque : la configuration et le mot de passe existants sont conservés.

3. Configurer l'envoi des emails dans `/etc/opengraffiti/opengraffiti.env`
   (`MAIL_TRANSPORT=smtp`, `SMTP_URL=…`), puis `sudo systemctl restart opengraffiti`. Tant que
   ce n'est pas fait, les liens de vérification n'apparaissent que dans le journal du service.

4. Créer le premier administrateur, après t'être inscrit sur le site :

   ```bash
   ssh <vps> 'cd /srv/opengraffiti/current/apps/server && sudo -u opengraffiti bash -c "set -a; . /etc/opengraffiti/opengraffiti.env; node dist/set-role.js <pseudo> ADMIN"'
   ```

## Déployer une nouvelle version

Depuis `main`, à jour et poussée :

```bash
infra/deploy/deploy.sh
```

Le script vérifie la branche et l'arbre de travail, lance lint, types et tests, envoie une
archive du commit (`git archive`), puis, sur le VPS :

1. installation des dépendances et compilation dans `/srv/opengraffiti/releases/<date>-<commit>` ;
2. migrations de la base (`prisma migrate deploy`) et mise à jour du bâtiment (graine) ;
3. installation du service systemd, de la sauvegarde et du site Nginx s'ils ont changé
   (`nginx -t` avant tout rechargement) ;
4. bascule atomique du lien `/srv/opengraffiti/current` et redémarrage ;
5. contrôle de santé (`/api/v1/health`) : **si la nouvelle version ne répond pas, l'ancienne est
   remise en service automatiquement** ;
6. ménage : les 5 dernières versions sont gardées.

Options : `--skip-checks` (sans lint ni tests), `--allow-dirty` (n'envoie que le dernier commit).

## Exploitation

| Commande                               | Effet                                               |
| -------------------------------------- | --------------------------------------------------- |
| `infra/deploy/deploy.sh --status`      | état du service et santé de l'API                   |
| `infra/deploy/deploy.sh --logs`        | 100 dernières lignes du journal                     |
| `infra/deploy/deploy.sh --rollback`    | revient à la version mise en service juste avant    |
| `infra/deploy/deploy.sh --backup`      | sauvegarde immédiate                                |
| `infra/deploy/deploy.sh --pull-backup` | copie la dernière sauvegarde dans `./backups/` (PC) |

Le retour arrière ne touche pas à la base : les migrations doivent donc rester compatibles
avec la version précédente (ajouts de colonnes ou de tables, jamais de suppression dans la
même version que le code qui cesse de s'en servir).

## Sauvegardes

`opengraffiti-backup.timer` lance chaque nuit (vers 3 h 17) `infra/backup/backup.sh` :

- `db-<date>.sql.gz` : export complet de la base, cohérent (`--single-transaction`) ;
- `storage-<date>/` : copie des images et brouillons, les fichiers inchangés étant partagés
  par liens durs avec la veille ;
- conservation 14 jours, dans `/var/backups/opengraffiti` (lisible par root seulement).

Une sauvegarde sur le même disque ne protège pas d'une perte du VPS : rapatrie-la
régulièrement avec `--pull-backup`.

### Restaurer

```bash
sudo systemctl stop opengraffiti
zcat /var/backups/opengraffiti/db-<date>.sql.gz | sudo mariadb opengraffiti
sudo rsync -a --delete /var/backups/opengraffiti/storage-<date>/ /var/lib/opengraffiti/storage/
sudo chown -R opengraffiti:opengraffiti /var/lib/opengraffiti/storage
sudo systemctl start opengraffiti
```

## Sécurité

- Le service tourne sous `opengraffiti`, sans shell, avec un système de fichiers en lecture
  seule hormis `/var/lib/opengraffiti` (`ProtectSystem=strict`).
- Node n'écoute que sur `127.0.0.1` ; MariaDB n'est joignable qu'en local.
- La configuration (mot de passe de base, SMTP) est en `640 root:opengraffiti`.
- En-têtes : HSTS, CSP stricte (`script-src 'self'`), `nosniff`, `frame-ancestors 'none'`.
- Les certificats se renouvellent par le timer de Certbot, qui recharge Nginx.

## Fichiers

| Fichier                                 | Rôle                                                |
| --------------------------------------- | --------------------------------------------------- |
| `infra/deploy/deploy.sh`                | pilotage depuis le PC                               |
| `infra/deploy/provision.sh`             | préparation d'un VPS neuf (idempotente)             |
| `infra/deploy/remote-release.sh`        | mise en service d'une version, retour arrière       |
| `infra/nginx/opengraffiti.conf`         | site Nginx (`__DOMAIN__` remplacé au déploiement)   |
| `infra/nginx/opengraffiti-headers.conf` | en-têtes de sécurité, inclus dans chaque `location` |
| `infra/systemd/*`                       | service, sauvegarde et son timer                    |
| `infra/backup/backup.sh`                | sauvegarde                                          |
| `infra/env/production.env.example`      | modèle de configuration de production               |
