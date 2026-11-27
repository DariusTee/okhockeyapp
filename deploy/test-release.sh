#!/usr/bin/env bash
# Run the real release controller against simulated Docker and probe responses.
set -Eeuo pipefail
ctl=$(cd "$(dirname "$0")/vps" && pwd)/okhockeyctl
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
export OKHOCKEY_STATE="$temp/state" OKHOCKEY_ROOT="$temp/app" OKHOCKEY_CONFIG="$temp/etc"
mkdir -p "$OKHOCKEY_STATE/data" "$OKHOCKEY_ROOT" "$OKHOCKEY_CONFIG" "$temp/bin"
cp "$(dirname "$ctl")/network.env" "$OKHOCKEY_CONFIG/network.env"
export PATH="$temp/bin:$PATH"
repo=ghcr.io/example/okhockey
printf '%s\n' "$repo" > "$OKHOCKEY_CONFIG/image-repository"
first="$repo@sha256:$(printf 'a%.0s' {1..64})"
second="$repo@sha256:$(printf 'b%.0s' {1..64})"
export CANDIDATE="$first" UNHEALTHY="$second" LOG="$temp/actions"
cat > "$temp/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$1 $2" in
  'pull '*) exit 0 ;;
  'image inspect') echo "$CANDIDATE" ;;
  'compose --project-name') echo "$APP_IMAGE" >> "$LOG"; [[ $APP_IMAGE != "$UNHEALTHY" ]] ;;
  *) exit 1 ;;
esac
MOCK
echo -e '#!/usr/bin/env bash\nexit 0' > "$temp/bin/curl"
cat > "$OKHOCKEY_ROOT/backup.sh" <<'MOCK'
#!/usr/bin/env bash
echo backup >> "$LOG"
MOCK
chmod 700 "$temp/bin/"* "$OKHOCKEY_ROOT/backup.sh"
bash "$ctl" update
[[ $(cat "$OKHOCKEY_STATE/current") == "$first" ]]
echo initialized > "$OKHOCKEY_STATE/data/hockey.sqlite"
export CANDIDATE="$second"
if bash "$ctl" update; then exit 1; fi
[[ $(cat "$OKHOCKEY_STATE/current") == "$first" ]]
[[ $(cat "$OKHOCKEY_STATE/rejected") == "$second" ]]
[[ $(tail -n3 "$LOG") == "$(printf 'backup\n%s\n%s' "$second" "$first")" ]]
count=$(wc -l < "$LOG")
if bash "$ctl" update; then exit 1; fi
[[ $(wc -l < "$LOG") == "$count" ]]
export UNHEALTHY=''
bash "$ctl" update --retry
[[ $(cat "$OKHOCKEY_STATE/current") == "$second" && $(cat "$OKHOCKEY_STATE/previous") == "$first" ]]
bash "$ctl" rollback
[[ $(cat "$OKHOCKEY_STATE/current") == "$first" && ! -e $OKHOCKEY_STATE/rejected ]]
echo 'Vorab-Backup, fehlgeschlagene Aktivierung, Rückkehr, Wiederholung und Rollback geprüft.'
