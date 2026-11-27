#!/usr/bin/env bash
# Integration test for a disposable Ubuntu CI runner using the candidate digest.
set -Eeuo pipefail
: "${APP_IMAGE:?Image fehlt}"
work=$(mktemp -d)
dc=(docker compose --project-name okhockey-ci -f deploy/vps/compose.yaml)
trap '"${dc[@]}" down -v; rm -rf -- "$work"' EXIT
sudo install -d -m 0755 /opt/okhockey /etc/okhockey
sudo install -d -m 0700 -o 1000 -g 1000 /var/lib/okhockey/data
# Only the isolated runner uses Caddy's internal CA. No DNS or public ACME request.
sudo cp deploy/vps/Caddyfile /opt/okhockey/Caddyfile
sed 's/^CADDY_TLS_POLICY=.*/CADDY_TLS_POLICY="tls internal"/' deploy/vps/network.env | sudo tee /etc/okhockey/network.env >/dev/null
printf 'PROXY_TOKEN=ci-test-only\n' | sudo tee /etc/okhockey/proxy.env >/dev/null
printf 'ADMIN_PASSWORD_SHA256=%s\nAPI_REQUESTS_PER_MINUTE=4\n' "$(printf test-only | sha256sum | cut -d' ' -f1)" | sudo tee /etc/okhockey/api.env >/dev/null
sudo touch /etc/okhockey/worker.env
# Exercise worker progress independently of federation availability.
"${dc[@]}" run --rm --no-deps worker node --input-type=module -e "import {openDb} from './backend/db.mjs'; const db=openDb();db.prepare('UPDATE competitions SET due=?').run(Date.now()+3600000);db.close()"
"${dc[@]}" up -d --wait --wait-timeout 150
"${dc[@]}" cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/root.crt"
client=(curl --silent --show-error --cacert "$work/root.crt" --noproxy '*' --resolve api.okhockey.de:443:127.0.0.1)
"${client[@]}" -f https://api.okhockey.de/ready
[[ $("${client[@]}" -f -o /dev/null -w '%{content_type}' https://api.okhockey.de/flags/de.svg) == image/svg+xml ]]
[[ $("${client[@]}" -f -o /dev/null -w '%{content_type}' https://api.okhockey.de/league-logos/ok-liga.png) == image/png ]]
[[ $("${client[@]}" -f -o /dev/null -w '%{content_type}' https://api.okhockey.de/logos/de-tus-dusseldorf-nord.jpg) == image/jpeg ]]
[[ $("${client[@]}" -o /dev/null -w '%{http_code}' https://api.okhockey.de/admin) == 401 ]]
"${client[@]}" -f -u admin:test-only https://api.okhockey.de/admin/status | jq -e '.worker.ok and (.sources | length>0)'
for n in {1..8}; do
  code=$("${client[@]}" -H "X-OKHockey-Client: 192.0.2.$n" -o /dev/null -w '%{http_code}' https://api.okhockey.de/v1/competitions)
  if [[ $code == 429 ]]; then break; fi
  [[ $code == 200 ]]
done
[[ $code == 429 ]]
echo 'HTTPS, Zertifikatskette, Bilddateien, Worker, Adminschutz und API-Limit geprüft.'
