#!/usr/bin/env bash
# shellcheck disable=SC2029 # les commandes distantes sont volontairement composées ici.
# Déploiement d'OpenGraffiti depuis ton PC vers le VPS (Linux, macOS, ou Git Bash sous Windows).
#
#   infra/deploy/deploy.sh                 vérifie, envoie et met en service la version courante
#   infra/deploy/deploy.sh --provision     prépare d'abord un VPS neuf (paquets, base, HTTPS)
#   infra/deploy/deploy.sh --rollback      remet en service la version précédente
#   infra/deploy/deploy.sh --status        état du service et de la santé de l'API
#   infra/deploy/deploy.sh --logs          derniers journaux du serveur
#   infra/deploy/deploy.sh --backup        lance une sauvegarde tout de suite
#   infra/deploy/deploy.sh --pull-backup   rapatrie la dernière sauvegarde dans ./backups/
#   infra/deploy/deploy.sh --admin <pseudo>      donne le rôle administrateur à un compte
#   infra/deploy/deploy.sh --moderator <pseudo>  donne le rôle modérateur à un compte
#
# Options : --skip-checks (sans lint ni tests), --allow-dirty (modifications non commitées
# ignorées : seul le dernier commit part). Configuration : infra/deploy/deploy.env.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
CONFIG=$ROOT/infra/deploy/deploy.env

usage() { sed -n '3,16p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }
log() { printf '\n==> %s\n' "$*"; }
fail() { echo "ERREUR : $*" >&2; exit 1; }

action=deploy
skip_checks=0
allow_dirty=0
provision=0
while [[ $# -gt 0 ]]; do
  case $1 in
    --provision) provision=1 ;;
    --rollback) action=rollback ;;
    --status) action=status ;;
    --logs) action=logs ;;
    --backup) action=backup ;;
    --pull-backup) action=pull-backup ;;
    --admin | --moderator)
      action=role
      [[ $1 == --admin ]] && role=ADMIN || role=MODERATOR
      pseudo=${2:-}
      [[ $pseudo =~ ^[A-Za-z0-9_-]{3,20}$ ]] || fail "pseudo invalide ou manquant après $1."
      shift ;;
    --skip-checks) skip_checks=1 ;;
    --allow-dirty) allow_dirty=1 ;;
    -h | --help) usage; exit 0 ;;
    *) usage; fail "option inconnue : $1" ;;
  esac
  shift
done

[[ -f $CONFIG ]] || fail "copie infra/deploy/deploy.env.example en infra/deploy/deploy.env et complète-le."
# Fichier possiblement écrit sous Windows : on retire la marque BOM et les retours chariot.
# shellcheck disable=SC1090
. <(sed -e '1s/^\xEF\xBB\xBF//' -e 's/\r$//' "$CONFIG")
: "${DEPLOY_HOST:?DEPLOY_HOST manquant dans deploy.env}"
DEPLOY_PORT=${DEPLOY_PORT:-22}
DEPLOY_BRANCH=${DEPLOY_BRANCH:-main}

ssh_opts=(-p "$DEPLOY_PORT" -o ServerAliveInterval=30)
remote() { ssh "${ssh_opts[@]}" -t "$DEPLOY_HOST" "$@"; }

# Les commandes du VPS demandent root : sudo si le compte SSH n'est pas root.
sudo_prefix() {
  if [[ $(ssh "${ssh_opts[@]}" "$DEPLOY_HOST" 'id -u') == 0 ]]; then echo ""; else echo "sudo"; fi
}

case $action in
  status)
    remote "systemctl --no-pager status opengraffiti | head -n 12"
    if [[ -n ${DEPLOY_DOMAIN:-} ]]; then curl -fsS "https://$DEPLOY_DOMAIN/api/v1/health"; echo; fi
    exit 0 ;;
  logs)
    remote "$(sudo_prefix) journalctl -u opengraffiti -n 100 --no-pager"
    exit 0 ;;
  backup)
    remote "$(sudo_prefix) systemctl start opengraffiti-backup.service && $(sudo_prefix) journalctl -u opengraffiti-backup -n 5 --no-pager"
    exit 0 ;;
  pull-backup)
    sudo=$(sudo_prefix)
    mkdir -p "$ROOT/backups"
    latest=$(ssh "${ssh_opts[@]}" "$DEPLOY_HOST" "$sudo ls -1 /var/backups/opengraffiti | grep '^db-' | sort | tail -n 1")
    [[ -n $latest ]] || fail "aucune sauvegarde sur le VPS."
    log "Téléchargement de $latest"
    ssh "${ssh_opts[@]}" "$DEPLOY_HOST" "$sudo cat /var/backups/opengraffiti/$latest" > "$ROOT/backups/$latest"
    stamp=${latest#db-}
    stamp=${stamp%.sql.gz}
    log "Fichiers (images et brouillons)"
    ssh "${ssh_opts[@]}" "$DEPLOY_HOST" "$sudo tar -C /var/backups/opengraffiti/storage-latest/ -czf - ." \
      > "$ROOT/backups/storage-$stamp.tar.gz"
    echo "Sauvegarde copiée dans backups/ (ignoré par Git)."
    exit 0 ;;
  role)
    # Les commandes passent par un script envoyé sur l'entrée standard : aucun souci de guillemets,
    # quel que soit le terminal du PC (PowerShell compris).
    # shellcheck disable=SC2087 # pseudo et rôle validés plus haut, substitués ici exprès.
    ssh "${ssh_opts[@]}" "$DEPLOY_HOST" "$(sudo_prefix) bash -s" <<REMOTE
cd /srv/opengraffiti/current/apps/server
runuser -u opengraffiti -- bash -c 'set -a; . /etc/opengraffiti/opengraffiti.env; set +a; node dist/set-role.js $pseudo $role'
REMOTE
    exit 0 ;;
  rollback)
    remote "$(sudo_prefix) bash /srv/opengraffiti/current/infra/deploy/remote-release.sh --rollback"
    exit 0 ;;
esac

cd "$ROOT"
log "Vérifications locales"
branch=$(git rev-parse --abbrev-ref HEAD)
[[ $branch == "$DEPLOY_BRANCH" ]] || fail "branche « $branch » : seule « $DEPLOY_BRANCH » se déploie."
if [[ $allow_dirty -eq 0 && -n $(git status --porcelain) ]]; then
  fail "modifications non commitées (commite-les, ou --allow-dirty pour n'envoyer que le dernier commit)."
fi
git fetch --quiet origin "$DEPLOY_BRANCH"
if [[ $(git rev-parse HEAD) != $(git rev-parse "origin/$DEPLOY_BRANCH") ]]; then
  fail "le commit local n'est pas celui de origin/$DEPLOY_BRANCH : pousse ou mets à jour d'abord."
fi
if [[ $skip_checks -eq 0 ]]; then
  pnpm lint
  pnpm typecheck
  pnpm test
fi

sha=$(git rev-parse --short=12 HEAD)
release_id="$(date -u +%Y%m%d-%H%M%S)-$sha"
archive=$(mktemp -t opengraffiti-XXXXXX.tar.gz)
trap 'rm -f "$archive"' EXIT
log "Archive de $sha"
git archive --format=tar.gz -o "$archive" HEAD

sudo=$(sudo_prefix)
log "Envoi vers $DEPLOY_HOST"
scp -P "$DEPLOY_PORT" -q "$archive" "$DEPLOY_HOST:/tmp/opengraffiti-$release_id.tar.gz"

if [[ $provision -eq 1 ]]; then
  : "${DEPLOY_DOMAIN:?DEPLOY_DOMAIN manquant dans deploy.env}"
  : "${DEPLOY_EMAIL:?DEPLOY_EMAIL manquant dans deploy.env}"
  log "Préparation du VPS"
  remote "$sudo bash -c 'set -e
    d=\$(mktemp -d)
    tar -xzf /tmp/opengraffiti-$release_id.tar.gz -C \"\$d\"
    bash \"\$d/infra/deploy/provision.sh\" $DEPLOY_DOMAIN $DEPLOY_EMAIL
    rm -rf \"\$d\"'"
fi

log "Mise en service"
remote "$sudo bash -c 'set -e
  d=/srv/opengraffiti/releases/$release_id
  mkdir -p \"\$d\"
  tar -xzf /tmp/opengraffiti-$release_id.tar.gz -C \"\$d\"
  rm -f /tmp/opengraffiti-$release_id.tar.gz
  bash \"\$d/infra/deploy/remote-release.sh\" \"\$d\"'"
