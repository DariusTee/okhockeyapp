#!/usr/bin/env bash
# Run on a dedicated Ubuntu VPS. An optional argument selects a different GHCR repository.
set -Eeuo pipefail
umask 077
[[ $EUID == 0 ]] || { echo 'Bitte mit sudo starten.' >&2; exit 1; }
repo=${1:-ghcr.io/dariustee/okhockeyapp}
[[ $repo =~ ^ghcr\.io/[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*$ ]] || { echo 'Aufruf: sudo bash install.sh ghcr.io/owner/repo (Kleinbuchstaben)' >&2; exit 2; }
# shellcheck disable=SC1091
source /etc/os-release
[[ $ID == ubuntu && ${VERSION_ID} =~ ^(22\.04|24\.04)$ ]] || { echo 'Ubuntu 22.04 oder 24.04 LTS erforderlich.' >&2; exit 1; }
src=$(cd "$(dirname "$0")" && pwd)
root=/opt/okhockey
conf=/etc/okhockey
state=/var/lib/okhockey
if [[ -s $conf/image-repository && $(cat "$conf/image-repository") != "$repo" ]]; then
  echo 'Vorhandene Installation verwendet ein anderes Repository.' >&2; exit 1
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg ufw sqlite3 restic openssl
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  install -d -m 0755 /etc/apt/keyrings
  key=$(mktemp)
  trap 'rm -f "$key"' EXIT
  curl -fsSL --retry 3 https://download.docker.com/linux/ubuntu/gpg -o "$key"
  fingerprint=$(gpg --batch --show-keys --with-colons "$key" | awk -F: '$1=="fpr" && !seen++ {print $10}')
  [[ $fingerprint == 9DC858229FC7DD38854AE2D88D81803C0EBFCD88 ]] || { echo 'Unerwarteter Docker-Signaturschlüssel.' >&2; exit 1; }
  install -m 0644 "$key" /etc/apt/keyrings/docker.asc
  cat > /etc/apt/sources.list.d/okhockey-docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $VERSION_CODENAME
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  chmod 0644 /etc/apt/sources.list.d/okhockey-docker.sources
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
docker compose version
# Verify access to the image before changing network rules or installed services.
if ! docker pull "$repo:production"; then
  [[ -t 0 ]] || { echo 'Image nicht verfügbar. Release und GHCR-Anmeldung für root prüfen.' >&2; exit 1; }
  read -r -p 'Privates GHCR-Paket? GitHub-Benutzer eingeben (leer zum Abbrechen): ' registry_user
  [[ -n $registry_user ]] || exit 1
  read -r -s -p 'GitHub-Token mit read:packages: ' registry_token
  printf '\n'
  printf '%s' "$registry_token" | docker login ghcr.io --username "$registry_user" --password-stdin
  unset registry_token
  docker pull "$repo:production"
fi
install -d -m 0755 "$root"
install -d -m 0700 "$conf" "$state"
install -d -m 0700 -o 1000 -g 1000 "$state/data"
if [[ ! -e $conf/network.env ]]; then install -m 0600 "$src/network.env" "$conf/network.env"; fi
# shellcheck source=/dev/null
source "$conf/network.env"
install -m 0644 "$src"/{compose.yaml,Caddyfile} "$root/"
install -m 0755 "$src"/{okhockeyctl,backup.sh} "$root/"
ln -sfn "$root/okhockeyctl" /usr/local/sbin/okhockeyctl
printf '%s\n' "$repo" > "$conf/image-repository"
if [[ ! -s $conf/admin-password ]]; then openssl rand -hex 24 > "$conf/admin-password"; fi
if [[ ! -s $conf/proxy.env ]]; then printf 'PROXY_TOKEN=%s\n' "$(openssl rand -hex 32)" > "$conf/proxy.env"; fi
if [[ ! -s $conf/restic-password ]]; then openssl rand -base64 48 > "$conf/restic-password"; fi
if [[ ! -e $conf/api.env ]]; then
  password_hash=$(tr -d '\n' < "$conf/admin-password" | sha256sum | cut -d' ' -f1)
  cat > "$conf/api.env" <<EOF
ADMIN_PASSWORD_SHA256=$password_hash
API_REQUESTS_PER_MINUTE=120
API_GLOBAL_PER_MINUTE=1800
SMTP_URL=
MAIL_FROM=
EOF
fi
if [[ ! -e $conf/worker.env ]]; then
  cat > "$conf/worker.env" <<'EOF'
SOURCE_REQUESTS_PER_MINUTE=90
FCM_PROJECT_ID=
FCM_SERVICE_ACCOUNT_JSON=
APNS_TOPIC=de.okhockey.app
APNS_KEY_ID=
APNS_TEAM_ID=
APNS_PRIVATE_KEY=
APNS_SANDBOX=0
EOF
fi
if [[ ! -e $conf/backup.env ]]; then printf 'RESTIC_REPOSITORY=%s\n' "$state/restic" > "$conf/backup.env"; fi
if [[ ! -e $conf/monitor.env ]]; then printf 'MONITOR_PING_URL=\n' > "$conf/monitor.env"; fi
chmod 0600 "$conf"/{admin-password,restic-password,*.env,image-repository}
# Include sshd configuration, the current session and any explicit socket-activation port.
ports=$(sshd -T | awk '$1=="port" {print $2}')
socket_ports=$(systemctl show ssh.socket -p Listen --value | grep -oE '[0-9]+ \(Stream\)' | cut -d' ' -f1 || true)
if [[ -n $socket_ports ]]; then ports+=$'\n'"$socket_ports"; fi
if [[ -n ${SSH_CONNECTION:-} ]]; then ports+=$'\n'"${SSH_CONNECTION##* }"; fi
if [[ -n ${SSH_PORT:-} ]]; then ports+=$'\n'"$SSH_PORT"; fi
[[ -n $ports ]] || { echo 'SSH-Port konnte nicht bestimmt werden.' >&2; exit 1; }
while read -r port; do
  if [[ ! $port =~ ^[0-9]+$ ]] || ((port<1 || port>65535)); then
    echo 'Ungültiger SSH-Port.' >&2; exit 1
  fi
  ufw allow "$port/tcp" comment 'SSH'
done < <(printf '%s\n' "$ports" | sort -u)
ufw allow 80/tcp comment 'Caddy HTTP und ACME'
ufw allow 443/tcp comment 'Caddy HTTPS'
ufw allow 443/udp comment 'Caddy HTTP3'
ufw default deny incoming
ufw default allow outgoing
ufw --force enable
systemctl enable ufw
install -m 0644 "$src"/systemd/* /etc/systemd/system/
systemctl daemon-reload
"$root/okhockeyctl" backup init
"$root/okhockeyctl" update --retry
"$root/okhockeyctl" start
APP_IMAGE=$(cat "$state/current") docker compose -f "$root/compose.yaml" exec -T caddy caddy validate --config /etc/caddy/Caddyfile
APP_IMAGE=$(cat "$state/current") docker compose -f "$root/compose.yaml" restart caddy
if [[ ${CADDY_TLS_POLICY:-} == 'tls internal' ]]; then
  APP_IMAGE=$(cat "$state/current") docker compose -f "$root/compose.yaml" cp caddy:/data/caddy/pki/authorities/local/root.crt "$conf/gateway-root.crt"
fi
"$root/okhockeyctl" backup run
systemctl enable --now okhockey.service okhockey-backup.timer okhockey-monitor.timer okhockey-update.timer
echo 'Backend eingerichtet. Admin-Passwort und Backup-Schlüssel liegen unter /etc/okhockey/.'
if ! "$root/okhockeyctl" ready; then
  echo 'HTTPS noch nicht bestätigt. DNS, Provider-Firewall und Caddy-Protokoll prüfen.' >&2
  exit 1
fi
