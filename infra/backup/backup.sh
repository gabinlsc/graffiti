#!/usr/bin/env bash
# Sauvegarde quotidienne d'OpenGraffiti, lancée par opengraffiti-backup.timer (en root).
#  - base : export complet et cohérent (--single-transaction), compressé ;
#  - images et brouillons : copie incrémentale (fichiers inchangés partagés par liens durs).
# Conservation : 14 jours. Restauration : docs/DEPLOY.md.
set -euo pipefail

ENV_FILE=${ENV_FILE:-/etc/opengraffiti/opengraffiti.env}
DEST=${BACKUP_DIR:-/var/backups/opengraffiti}
KEEP_DAYS=${KEEP_DAYS:-14}

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

# Nom de la base : dernier segment de DATABASE_URL, sans paramètres.
db_name=${DATABASE_URL##*/}
db_name=${db_name%%\?*}

stamp=$(date +%Y-%m-%d-%H%M)
umask 077
mkdir -p "$DEST"

# root s'authentifie à MariaDB par le socket Unix : aucun mot de passe sur la ligne de commande.
mariadb-dump --single-transaction --quick --routines --triggers "$db_name" \
  | gzip -9 > "$DEST/db-$stamp.sql.gz.part"
mv "$DEST/db-$stamp.sql.gz.part" "$DEST/db-$stamp.sql.gz"

link_dest=()
if [[ -d "$DEST/storage-latest" ]]; then
  link_dest=(--link-dest="$DEST/storage-latest")
fi
rsync -a --delete "${link_dest[@]}" "$STORAGE_DIR/" "$DEST/storage-$stamp/"
# rsync recopie la date du dossier source : on la remet à maintenant pour la conservation.
touch "$DEST/storage-$stamp"
ln -sfn "storage-$stamp" "$DEST/storage-latest"

find "$DEST" -maxdepth 1 -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
find "$DEST" -maxdepth 1 -type d -name 'storage-*' -mtime +"$KEEP_DAYS" -exec rm -rf {} +

echo "Sauvegarde terminée : $DEST/db-$stamp.sql.gz et $DEST/storage-$stamp"
