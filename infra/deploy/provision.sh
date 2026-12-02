#!/usr/bin/env bash
# Préparation d'un VPS neuf (Debian 12 ou Ubuntu 24.04), une seule fois, en root.
# Lancé par `infra/deploy/deploy.sh --provision` ; idempotent : peut être relancé sans risque.
#
#   provision.sh <domaine> <email pour Let's Encrypt>
set -euo pipefail

DOMAIN=${1:?Usage : provision.sh <domaine> <email>}
EMAIL=${2:?Usage : provision.sh <domaine> <email>}
APP_USER=opengraffiti
APP_DIR=/srv/opengraffiti
DATA_DIR=/var/lib/opengraffiti
ENV_DIR=/etc/opengraffiti
ENV_FILE=$ENV_DIR/opengraffiti.env
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

log() { printf '\n==> %s\n' "$*"; }

[[ $EUID -eq 0 ]] || { echo "À lancer en root." >&2; exit 1; }

log "Paquets système"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl gnupg nginx mariadb-server certbot rsync openssl iproute2

if ! command -v node >/dev/null || [[ $(node -p 'process.versions.node.split(".")[0]') -lt 22 ]]; then
  log "Node.js 22"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
    | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  apt-get update -q
  apt-get install -y -q nodejs
fi
corepack enable

log "Compte et dossiers"
if ! id "$APP_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
fi
install -d -o "$APP_USER" -g "$APP_USER" -m 0755 "$APP_DIR" "$APP_DIR/releases"
install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$DATA_DIR" "$DATA_DIR/storage"
install -d -o root -g "$APP_USER" -m 0750 "$ENV_DIR"
install -d -o root -g root -m 0700 /var/backups/opengraffiti
install -d -m 0755 /var/www/certbot

systemctl enable --now nginx

log "Base de données"
systemctl enable --now mariadb
if [[ ! -f $ENV_FILE ]]; then
  db_password=$(openssl rand -hex 24)
  mariadb <<SQL
CREATE DATABASE IF NOT EXISTS opengraffiti CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'opengraffiti'@'localhost' IDENTIFIED BY '${db_password}';
ALTER USER 'opengraffiti'@'localhost' IDENTIFIED BY '${db_password}';
GRANT ALL PRIVILEGES ON opengraffiti.* TO 'opengraffiti'@'localhost';
FLUSH PRIVILEGES;
SQL
  mail_domain=${DOMAIN#*.}
  # Serveur partagé : premier port libre à partir de 3000 (un autre service peut déjà l'utiliser).
  app_port=3000
  while ss -ltnH "sport = :$app_port" | grep -q .; do app_port=$((app_port + 1)); done
  sed -e "s/__DOMAIN__/${DOMAIN}/g" \
      -e "s/__PORT__/${app_port}/g" \
      -e "s/__DB_PASSWORD__/${db_password}/g" \
      -e "s/__MAIL_DOMAIN__/${mail_domain}/g" \
      "$HERE/../env/production.env.example" > "$ENV_FILE"
  chown root:"$APP_USER" "$ENV_FILE"
  chmod 0640 "$ENV_FILE"
  echo "Configuration créée : $ENV_FILE (mot de passe de base généré, port $app_port)."
else
  echo "Configuration existante conservée : $ENV_FILE"
fi

log "Certificat HTTPS pour $DOMAIN"
if [[ ! -f /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]]; then
  # Site provisoire, le temps que Let's Encrypt vérifie le domaine.
  cat > /etc/nginx/sites-available/opengraffiti-bootstrap <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 503; }
}
NGINX
  ln -sfn /etc/nginx/sites-available/opengraffiti-bootstrap /etc/nginx/sites-enabled/opengraffiti-bootstrap
  nginx -t
  systemctl reload-or-restart nginx
  certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" \
    --email "$EMAIL" --agree-tos --no-eff-email --non-interactive \
    --deploy-hook "systemctl reload nginx"
  rm -f /etc/nginx/sites-enabled/opengraffiti-bootstrap /etc/nginx/sites-available/opengraffiti-bootstrap
else
  echo "Certificat déjà présent."
fi

log "Préparation terminée"
echo "Le premier déploiement installe le site Nginx, le service et la sauvegarde quotidienne."
