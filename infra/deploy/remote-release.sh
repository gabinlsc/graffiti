#!/usr/bin/env bash
# Mise en service d'une version sur le VPS, en root. Lancé par infra/deploy/deploy.sh.
#
#   remote-release.sh <dossier de la version>      installe, compile, migre et bascule
#   remote-release.sh --rollback                   revient à la version précédente
#
# La bascule est atomique (lien symbolique `current`) ; si le serveur ne répond pas après le
# redémarrage, l'ancienne version est remise en service automatiquement.
set -euo pipefail

APP_USER=opengraffiti
APP_DIR=/srv/opengraffiti
ENV_FILE=/etc/opengraffiti/opengraffiti.env
KEEP_RELEASES=5
# Pile des versions réellement mises en service, la dernière ligne étant celle en service.
DEPLOYED_LOG=$APP_DIR/deployed.log

log() { printf '\n==> %s\n' "$*"; }
fail() { echo "ERREUR : $*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || fail "à lancer en root."
[[ -f $ENV_FILE ]] || fail "$ENV_FILE introuvable : lancer d'abord deploy.sh --provision."

# shellcheck disable=SC1090
port=$(set -a; . "$ENV_FILE"; echo "${PORT:-3000}")
# shellcheck disable=SC1090
origin=$(set -a; . "$ENV_FILE"; echo "$WEB_ORIGIN")
domain=${origin#https://}
domain=${domain%%/*}

# Commande lancée en tant qu'utilisateur du service, avec la configuration de production.
as_app() {
  runuser -u "$APP_USER" -- env HOME="$APP_DIR" HUSKY=0 COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    bash -c "set -a; . '$ENV_FILE'; set +a; $1"
}

healthy() {
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:${port}/api/v1/health" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}

switch_to() {
  ln -sfn "$1" "$APP_DIR/current.next"
  mv -T "$APP_DIR/current.next" "$APP_DIR/current"
  systemctl restart opengraffiti
}

# Fichiers système de la version (service, sauvegarde, Nginx), remplacés seulement s'ils changent.
install_system_files() {
  local release=$1 changed=0 unit
  for unit in opengraffiti.service opengraffiti-backup.service opengraffiti-backup.timer; do
    if ! cmp -s "$release/infra/systemd/$unit" "/etc/systemd/system/$unit"; then
      install -m 0644 "$release/infra/systemd/$unit" "/etc/systemd/system/$unit"
      changed=1
    fi
  done
  if [[ $changed -eq 1 ]]; then systemctl daemon-reload; fi
  systemctl enable opengraffiti.service opengraffiti-backup.timer >/dev/null
  systemctl start opengraffiti-backup.timer

  if [[ ! -f /etc/letsencrypt/live/$domain/fullchain.pem ]]; then
    echo "Pas de certificat pour $domain : site Nginx non installé (lancer --provision)."
    return
  fi
  local tmp
  tmp=$(mktemp -d)
  sed "s/__DOMAIN__/${domain}/g" "$release/infra/nginx/opengraffiti.conf" > "$tmp/site"
  # Noyau sans IPv6 : Nginx refuserait de démarrer sur les adresses [::].
  if [[ ! -e /proc/net/if_inet6 ]]; then sed -i '/listen \[::\]/d' "$tmp/site"; fi
  sed "s/__DOMAIN__/${domain}/g" "$release/infra/nginx/opengraffiti-headers.conf" > "$tmp/headers"
  if ! cmp -s "$tmp/site" /etc/nginx/sites-available/opengraffiti \
    || ! cmp -s "$tmp/headers" /etc/nginx/snippets/opengraffiti-headers.conf; then
    install -d /etc/nginx/snippets
    cp /etc/nginx/sites-available/opengraffiti "$tmp/site.previous" 2>/dev/null || true
    cp /etc/nginx/snippets/opengraffiti-headers.conf "$tmp/headers.previous" 2>/dev/null || true
    install -m 0644 "$tmp/site" /etc/nginx/sites-available/opengraffiti
    install -m 0644 "$tmp/headers" /etc/nginx/snippets/opengraffiti-headers.conf
    ln -sfn /etc/nginx/sites-available/opengraffiti /etc/nginx/sites-enabled/opengraffiti
    rm -f /etc/nginx/sites-enabled/default
    if nginx -t; then
      systemctl reload-or-restart nginx
    else
      echo "Configuration Nginx refusée : l'ancienne est remise en place." >&2
      if [[ -f $tmp/site.previous ]]; then
        install -m 0644 "$tmp/site.previous" /etc/nginx/sites-available/opengraffiti
      else
        rm -f /etc/nginx/sites-enabled/opengraffiti /etc/nginx/sites-available/opengraffiti
      fi
      if [[ -f $tmp/headers.previous ]]; then
        install -m 0644 "$tmp/headers.previous" /etc/nginx/snippets/opengraffiti-headers.conf
      fi
      rm -rf "$tmp"
      fail "nginx -t a échoué."
    fi
  fi
  rm -rf "$tmp"
}

if [[ ${1:-} == --rollback ]]; then
  [[ -f $DEPLOYED_LOG ]] || fail "aucun historique de mise en service."
  current=$(basename "$(readlink -f "$APP_DIR/current")")
  # Dernière version mise en service avant celle-ci, et toujours présente sur le disque.
  previous=$(tac "$DEPLOYED_LOG" | awk -v cur="$current" '$0 != cur' \
    | while read -r id; do [[ -d $APP_DIR/releases/$id ]] && { echo "$id"; break; }; done)
  [[ -n $previous ]] || fail "aucune version précédente disponible."
  log "Retour à $previous"
  switch_to "$APP_DIR/releases/$previous"
  healthy || fail "la version précédente ne répond pas non plus."
  # La version abandonnée sort de la pile : un second retour remonte encore d'un cran.
  grep -vxF "$current" "$DEPLOYED_LOG" > "$DEPLOYED_LOG.next" || true
  mv "$DEPLOYED_LOG.next" "$DEPLOYED_LOG"
  echo "Version en service : $previous"
  exit 0
fi

release=${1:?Usage : remote-release.sh <dossier de la version> | --rollback}
[[ -d $release ]] || fail "$release introuvable."
release=$(readlink -f "$release")
chown -R "$APP_USER:$APP_USER" "$release"

log "Dépendances"
as_app "cd '$release' && corepack pnpm install --frozen-lockfile --prod=false"

log "Compilation"
as_app "cd '$release' && corepack pnpm --filter @opengraffiti/server --filter @opengraffiti/web run build"

log "Migrations de la base"
as_app "cd '$release/apps/server' && corepack pnpm exec prisma migrate deploy"

log "Bâtiment (graine)"
as_app "cd '$release/apps/server' && node dist/seed.js"

install_system_files "$release"

previous=$(readlink -f "$APP_DIR/current" 2>/dev/null || true)
log "Bascule vers $(basename "$release")"
switch_to "$release"

if ! healthy; then
  journalctl -u opengraffiti -n 40 --no-pager >&2 || true
  if [[ -n $previous && -d $previous ]]; then
    echo "La nouvelle version ne répond pas : retour à $(basename "$previous")." >&2
    switch_to "$previous"
    healthy || echo "Attention : l'ancienne version ne répond pas non plus." >&2
  fi
  fail "déploiement annulé."
fi

grep -vxF "$(basename "$release")" "$DEPLOYED_LOG" > "$DEPLOYED_LOG.next" 2>/dev/null || true
basename "$release" >> "$DEPLOYED_LOG.next"
mv "$DEPLOYED_LOG.next" "$DEPLOYED_LOG"

log "Ménage (on garde les $KEEP_RELEASES dernières versions)"
find "$APP_DIR/releases" -mindepth 1 -maxdepth 1 -type d -printf '%p\n' \
  | sort -r | tail -n +$((KEEP_RELEASES + 1)) \
  | while read -r old; do
      [[ $old == "$(readlink -f "$APP_DIR/current")" ]] || rm -rf "$old"
    done

echo
echo "Version $(basename "$release") en service sur https://$domain"
