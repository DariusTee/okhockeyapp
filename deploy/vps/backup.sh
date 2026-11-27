#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
state=${OKHOCKEY_STATE:-/var/lib/okhockey}
conf=${OKHOCKEY_CONFIG:-/etc/okhockey}
# Root-owned shell assignments for restic, including optional S3 credentials.
set -a
# shellcheck source=/dev/null
source "$conf/backup.env"
set +a
export RESTIC_PASSWORD_FILE="$conf/restic-password"
export RESTIC_REPOSITORY
validate() {
  local result
  result=$(sqlite3 -readonly "$1" 'PRAGMA quick_check;') && [[ $result == ok ]] || return 1
  result=$(sqlite3 -readonly "$1" 'PRAGMA foreign_key_check;') && [[ -z $result ]] || return 1
  result=$(sqlite3 -readonly "$1" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='users';") && [[ $result == 1 ]]
}
case ${1:-run} in
  init)
    if ! restic cat config >/dev/null 2>&1; then restic init; fi
    ;;
  run)
    scratch=$(mktemp -d "$state/snapshot.XXXXXXXX")
    trap 'rm -f -- "$scratch"/hockey.sqlite{,-wal,-shm,-journal}; rmdir -- "$scratch"' EXIT
    test -s "$state/data/hockey.sqlite"
    sqlite3 -readonly -cmd '.timeout 30000' "$state/data/hockey.sqlite" ".backup '$scratch/hockey.sqlite'"
    validate "$scratch/hockey.sqlite"
    restic backup --host okhockey-vps --tag okhockey-db --stdin --stdin-filename hockey.sqlite < "$scratch/hockey.sqlite"
    restic forget --host okhockey-vps --tag okhockey-db --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
    restic check
    date +%s > "$state/backup-ok.tmp"
    mv -f "$state/backup-ok.tmp" "$state/backup-ok"
    ;;
  restore)
    target=${2:?Bitte einen neuen Zieldateinamen angeben}
    [[ ! -e $target && ! -L $target ]] || { echo 'Ziel existiert bereits.' >&2; exit 1; }
    tmp=$(mktemp "$(dirname -- "$target")/.okhockey-restore.XXXXXXXX")
    trap 'rm -f -- "$tmp"{,-wal,-shm,-journal}' EXIT
    restic dump --host okhockey-vps --tag okhockey-db "${3:-latest}" hockey.sqlite > "$tmp"
    validate "$tmp"
    ln -- "$tmp" "$target"
    ;;
  *) echo 'Aufruf: backup.sh init | run | restore NEUE_DATEI [SNAPSHOT]' >&2; exit 2 ;;
esac
