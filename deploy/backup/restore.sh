#!/usr/bin/env bash
# Restores the database and blobs from a backup archive. Run as root:
#
#   sudo /opt/dashboard/deploy/backup/restore.sh [--identity <age identity file>] <dash-...tar.zst | dash-...tar.zst.age>
#
# Order: unpack and verify everything in a staging directory first (owner and mode are set there too); only then
# stop the service, move the current database, -wal, -shm and blobs aside into <data>/pre-restore-<UTC stamp>/
# (nothing is deleted), move the restored files in place, start the service and wait for the health check. If
# anything fails after the stop, the exact commands to go back are printed. Migrations run when the server starts.
# secret.key is never part of an archive.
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
      sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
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
# Relative arguments are resolved here, before the working directory changes.
FILE="$(readlink -f -- "$FILE")"
[ -z "$IDENTITY" ] || IDENTITY="$(readlink -f -- "$IDENTITY")"
cd /
if [ -z "$DASH_ROOT" ] && [ "$(id -u)" -ne 0 ]; then
  die "run as root: sudo $0 $FILE"
fi

DATA="${DASH_DATA_DIR:-$(rp "$DATA_DIR_ABS")}"
export DASH_DATA_DIR="$DATA"
BACKUPS="$DATA/backups"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ASIDE="$DATA/pre-restore-$STAMP"
STAGE=""
ARMED=0

# Printed whenever something goes wrong after the service was stopped.
print_goback() {
  cat >&2 <<EOF

The restore did not finish. The previous data is in $ASIDE.
To go back to it, run these lines one at a time (a line may report that a file does not exist; that is fine):
  sudo systemctl stop dashboard.service
  sudo mkdir -p '$DATA/restore-failed-$STAMP'
  sudo mv '$DATA/dashboard.sqlite' '$DATA/restore-failed-$STAMP/'
  sudo mv '$DATA/dashboard.sqlite-wal' '$DATA/restore-failed-$STAMP/'
  sudo mv '$DATA/dashboard.sqlite-shm' '$DATA/restore-failed-$STAMP/'
  sudo mv '$DATA/blobs' '$DATA/restore-failed-$STAMP/'
  sudo mv '$ASIDE/dashboard.sqlite' '$DATA/dashboard.sqlite'
  sudo mv '$ASIDE/dashboard.sqlite-wal' '$DATA/dashboard.sqlite-wal'
  sudo mv '$ASIDE/dashboard.sqlite-shm' '$DATA/dashboard.sqlite-shm'
  sudo mv '$ASIDE/blobs' '$DATA/blobs'
  sudo systemctl start dashboard.service
EOF
}

on_exit() {
  local rc=$?
  trap - EXIT
  [ -z "$STAGE" ] || rm -rf -- "$STAGE"
  if [ "$rc" -ne 0 ] && [ "$ARMED" = 1 ]; then
    print_goback
  fi
  exit "$rc"
}
trap on_exit EXIT
trap 'exit 143' TERM INT

# The same lock as the nightly backup: a backup must not run while the database is swapped. The lock file must
# belong to the service user, or later nightly backups (running as that user) could not open it.
if [ "$DASH_DRY_RUN" != 1 ]; then
  [ -d "$BACKUPS" ] || die "$BACKUPS does not exist"
  : >>"$BACKUPS/.lock"
  chown "$APP_USER:$APP_USER" "$BACKUPS/.lock"
  chmod 0600 "$BACKUPS/.lock"
  exec 9>>"$BACKUPS/.lock"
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
    IDENTITY="$(readlink -f -- "$IDENTITY")"
  fi
  [ -r "$IDENTITY" ] || die "cannot read the identity file $IDENTITY"
  log "decrypting"
  age -d -i "$IDENTITY" -o "$STAGE/archive.tar.zst" "$FILE" || die "decryption failed (wrong identity?)"
  ARCHIVE="$STAGE/archive.tar.zst"
fi

# All listings go to files and are searched there: `... | grep -q` under pipefail fails open on big archives
# (grep exits at the first match, the producer dies with SIGPIPE, the pipeline "fails" and the check is skipped).
log "checking the archive"
zstd -t -q "$ARCHIVE" || die "$FILE is not a valid zstd archive (damaged?)"
zstd -dc "$ARCHIVE" | tar -tf - >"$STAGE/names" || die "$FILE is not a readable tar archive"
zstd -dc "$ARCHIVE" | tar -tvf - >"$STAGE/listing" || die "$FILE is not a readable tar archive"
if grep -qE '(^/|(^|/)\.\.(/|$))' "$STAGE/names"; then
  die "the archive contains absolute paths or '..': refusing."
fi
if grep -qE '(^|/)secret\.key/?$' "$STAGE/names"; then
  die "the archive contains secret.key: not one of our backups, refusing."
fi
# Only plain files and directories: the first character of the mode column is the type.
if grep -q '^[^-d]' "$STAGE/listing"; then
  die "the archive contains links or special files: refusing."
fi

mkdir "$STAGE/x"
zstd -dc "$ARCHIVE" | tar -xf - -C "$STAGE/x" --no-same-owner --no-same-permissions
[ -f "$STAGE/x/dashboard.sqlite" ] || die "the archive has no dashboard.sqlite"
dash_cli verify "$STAGE/x/dashboard.sqlite" >/dev/null || die "the database in the archive failed its integrity check; nothing was changed."
log "archive verified"

# Owner and mode are set in staging, so that after the stop only renames remain (staging is on the same file
# system: no copy, no extra space, no half-written live database).
chmod 0640 "$STAGE/x/dashboard.sqlite"
chown "$APP_USER:$APP_USER" "$STAGE/x/dashboard.sqlite"
if [ -d "$STAGE/x/blobs" ]; then
  find "$STAGE/x/blobs" -type d -exec chmod 0750 {} +
  find "$STAGE/x/blobs" -type f -exec chmod 0600 {} +
  chown -R "$APP_USER:$APP_USER" "$STAGE/x/blobs"
fi

log "stopping dashboard.service"
systemctl stop dashboard.service
ARMED=1

log "moving the current data aside to $ASIDE"
mkdir "$ASIDE"
chmod 0700 "$ASIDE"
for f in dashboard.sqlite dashboard.sqlite-wal dashboard.sqlite-shm blobs; do
  if [ -e "$DATA/$f" ]; then mv -- "$DATA/$f" "$ASIDE/$f"; fi
done
mv -- "$STAGE/x/dashboard.sqlite" "$DATA/dashboard.sqlite"
if [ -d "$STAGE/x/blobs" ]; then mv -- "$STAGE/x/blobs" "$DATA/blobs"; fi

log "starting dashboard.service"
systemctl start dashboard.service
wait_for_health || die "the restored data did not come up healthy (see the commands below)."
ARMED=0

log "restored from $FILE"
echo "  The previous data is kept in $ASIDE (delete it once you are sure)."
echo "  Secrets (passwords for external services) need the secret.key that was in use when they were saved."
