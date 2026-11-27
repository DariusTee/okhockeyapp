#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ops=$(cd "$(dirname "$0")/vps" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export OKHOCKEY_STATE="$tmp/state" OKHOCKEY_CONFIG="$tmp/config" RESTIC_CACHE_DIR="$tmp/cache"
mkdir -p "$OKHOCKEY_STATE/data" "$OKHOCKEY_CONFIG"
printf 'RESTIC_REPOSITORY=%s\n' "$tmp/repo" > "$OKHOCKEY_CONFIG/backup.env"
openssl rand -hex 32 > "$OKHOCKEY_CONFIG/restic-password"
bash "$ops/backup.sh" init
python3 - "$ops/backup.sh" "$OKHOCKEY_STATE/data/hockey.sqlite" <<'PY'
import os, sqlite3, subprocess, sys
db = sqlite3.connect(sys.argv[2])
db.execute("pragma journal_mode=wal")
db.execute("pragma wal_autocheckpoint=0")
db.execute("create table users(id text primary key)")
db.execute("insert into users values ('okhockey-restore-marker')")
db.commit()
assert os.path.getsize(sys.argv[2] + "-wal") > 0
subprocess.run(["bash", sys.argv[1], "run"], check=True)
db.close()
PY
bash "$ops/backup.sh" restore "$tmp/recovered.sqlite"
[[ $(sqlite3 -readonly "$tmp/recovered.sqlite" 'select id from users;') == okhockey-restore-marker ]]
if bash "$ops/backup.sh" restore "$tmp/recovered.sqlite"; then echo 'Zieldatei überschrieben' >&2; exit 1; fi
printf '%s\n' wrong-password > "$OKHOCKEY_CONFIG/restic-password"
if bash "$ops/backup.sh" restore "$tmp/wrong.sqlite"; then echo 'Entschlüsselung ohne Schlüssel möglich' >&2; exit 1; fi
[[ ! -e $tmp/wrong.sqlite ]]
echo 'WAL-Snapshot, verschlüsselte Wiederherstellung und Fehlerschutz bestanden.'
