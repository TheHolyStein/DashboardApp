#!/usr/bin/env bash
# Restores the database and blobs from a backup archive. Run as root:
#
#   sudo /opt/dashboard/deploy/backup/restore.sh [--identity <age identity file>] <dash-...tar.zst | dash-...tar.zst.age>
#
# Order: unpack and verify everything in a staging directory first; only then stop the service, move the
# current database, -wal, -shm and blobs aside into <data>/pre-restore-<UTC stamp>/ (nothing is deleted),
# put the restored files in place, start the service and wait for the health check. If that fails, the exact
# commands to go back are printed. Migrations run when the server starts. secret.key is never part of an archive.
# Test seams: DASH_ROOT, DASH_DRY_RUN, DASH_BACKUP_CLI.
set -euo pipefail
umask 077

BACKUP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
DEPLOY_DIR="$(dirname -- "$BACKUP_DIR")"
# shellcheck source=../lib/common.sh
. "$DEPLOY_DIR/lib/common.sh"
# shellcheck source=../lib/health.sh
. "$DEPLOY_DIR/lib/health.sh"
# shellcheck source=env.sh
. "$BACKUP_DIR/env.sh"

IDENTITY=""
FILE=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --identity)
      [ "$#" -ge 2 ] || die "--identity needs a file"
      IDENTITY="$2"
      shift
      ;;
    -h | --help)
      sed -n '2,11p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*) die "unknown option: $1 (try --help)" ;;
    *)
      [ -z "$FILE" ] || die "only one archive can be restored at a time"
      FILE="$1"
      ;;
  esac
  shift
done
[ -n "$FILE" ] || die "usage: restore.sh [--identity <age identity file>] <archive>"
[ -f "$FILE" ] && [ -r "$FILE" ] || die "cannot read $FILE"
if [ -z "$DASH_ROOT" ] && [ "$(id -u)" -ne 0 ]; then
  die "run as root: sudo $0 $FILE"
fi

DATA="${DASH_DATA_DIR:-$(rp "$DATA_DIR_ABS")}"
export DASH_DATA_DIR="$DATA"
BACKUPS="$DATA/backups"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ASIDE="$DATA/pre-restore-$STAMP"
STAGE=""

cleanup() {
  [ -z "$STAGE" ] || rm -rf -- "$STAGE"
}
trap cleanup EXIT

# The same lock as the nightly backup: a backup must not run while the database is swapped.
if [ "$DASH_DRY_RUN" != 1 ]; then
  [ -d "$BACKUPS" ] || die "$BACKUPS does not exist"
  exec 9>"$BACKUPS/.lock"
  flock -n 9 || die "a backup is running; try again in a few minutes"
fi

if [ "$DASH_DRY_RUN" = 1 ]; then
  echo "+ (unpack $FILE into a staging directory and verify it)"
  echo "+ (stop dashboard.service, move the current database and blobs to $ASIDE)"
  echo "+ (put the restored database and blobs in $DATA, start dashboard.service, health check)"
  exit 0
fi

STAGE="$(mktemp -d "$DATA/.restore-stage.XXXXXX")"
ARCHIVE="$FILE"

if [[ $FILE == *.age ]]; then
  if [ -z "$IDENTITY" ]; then
    [ -t 0 ] || die "the archive is encrypted: pass the age identity file with --identity <file>"
    read -r -p "Path of the age identity file: " IDENTITY
  fi
  [ -r "$IDENTITY" ] || die "cannot read the identity file $IDENTITY"
  log "decrypting"
  age -d -i "$IDENTITY" -o "$STAGE/archive.tar.zst" "$FILE" || die "decryption failed (wrong identity?)"
  ARCHIVE="$STAGE/archive.tar.zst"
fi

log "checking the archive"
zstd -t -q "$ARCHIVE" || die "$FILE is not a valid zstd archive (damaged?)"
zstd -dc "$ARCHIVE" | tar -tf - >"$STAGE/names" || die "$FILE is not a readable tar archive"
if grep -qE '(^/|(^|/)\.\.(/|$))' "$STAGE/names"; then
  die "the archive contains absolute paths or '..': refusing."
fi
if grep -qE '(^|/)secret\.key$' "$STAGE/names"; then
  die "the archive contains secret.key: not one of our backups, refusing."
fi
# Only plain files and directories; the first character of the mode column is the type.
if zstd -dc "$ARCHIVE" | tar -tvf - | cut -c1 | grep -qvE '^[-d]$'; then
  die "the archive contains links or special files: refusing."
fi

mkdir "$STAGE/x"
zstd -dc "$ARCHIVE" | tar -xf - -C "$STAGE/x" --no-same-owner --no-same-permissions
[ -f "$STAGE/x/dashboard.sqlite" ] || die "the archive has no dashboard.sqlite"
dash_cli verify "$STAGE/x/dashboard.sqlite" >/dev/null || die "the database in the archive failed its integrity check; nothing was changed."
log "archive verified"

log "stopping dashboard.service"
systemctl stop dashboard.service

log "moving the current data aside to $ASIDE"
mkdir "$ASIDE"
for f in dashboard.sqlite dashboard.sqlite-wal dashboard.sqlite-shm blobs; do
  if [ -e "$DATA/$f" ]; then mv -- "$DATA/$f" "$ASIDE/$f"; fi
done

cp -- "$STAGE/x/dashboard.sqlite" "$DATA/dashboard.sqlite"
chmod 0640 "$DATA/dashboard.sqlite"
chown "$APP_USER:$APP_USER" "$DATA/dashboard.sqlite"
if [ -d "$STAGE/x/blobs" ]; then
  mv -- "$STAGE/x/blobs" "$DATA/blobs"
  find "$DATA/blobs" -type d -exec chmod 0750 {} +
  find "$DATA/blobs" -type f -exec chmod 0600 {} +
  chown -R "$APP_USER:$APP_USER" "$DATA/blobs"
fi
chmod 0700 "$ASIDE"

log "starting dashboard.service"
systemctl start dashboard.service
if ! wait_for_health; then
  cat >&2 <<EOF

The restored data did not come up healthy. The previous data is in $ASIDE.
To go back, run these lines one at a time:
  systemctl stop dashboard.service
  mkdir '$DATA/restore-failed-$STAMP'
  mv '$DATA/dashboard.sqlite' '$DATA/restore-failed-$STAMP/'
  mv '$DATA/dashboard.sqlite-wal' '$DATA/restore-failed-$STAMP/'
  mv '$DATA/dashboard.sqlite-shm' '$DATA/restore-failed-$STAMP/'
  mv '$DATA/blobs' '$DATA/restore-failed-$STAMP/'
  mv '$ASIDE/dashboard.sqlite' '$DATA/dashboard.sqlite'
  mv '$ASIDE/dashboard.sqlite-wal' '$DATA/dashboard.sqlite-wal'
  mv '$ASIDE/dashboard.sqlite-shm' '$DATA/dashboard.sqlite-shm'
  mv '$ASIDE/blobs' '$DATA/blobs'
  systemctl start dashboard.service
(The -wal, -shm and blobs lines may report that the file does not exist; that is fine.)
EOF
  exit 1
fi

log "restored from $FILE"
echo "  The previous data is kept in $ASIDE (delete it once you are sure)."
echo "  Secrets (passwords for external services) need the secret.key that was in use when they were saved."
