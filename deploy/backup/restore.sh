#!/usr/bin/env bash
# Restores the database and blobs from a backup archive. Run as root:
#
#   sudo /opt/dashboard/deploy/backup/restore.sh [--identity <age identity file>] <dash-...tar.zst | dash-...tar.zst.age>
#
# Order: unpack and verify everything in a staging directory first (owner and mode are set there too); only then
# stop the service, move the current database, -wal, -shm and blobs aside into dashboard-pre-restore-<UTC stamp>/
# next to the data directory (nothing is deleted), move the restored files in place, start the service and wait for
# the health check. If anything fails after the stop, the commands to go back are printed. Migrations run when the
# server starts. secret.key is never part of an archive.
#
# Root works here next to a directory the service user owns, and that user must not be able to steer root with a
# planted link. So: staging and the "aside" directory live in the root-owned parent of the data directory, nothing
# is created, chown'ed or chmod'ed inside the service user's directories except by rename (mv -T never follows a
# link at the destination, and renaming a planted link moves the link itself), and the lock is the backups
# directory itself, not a file in it.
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
      sed -n '2,5p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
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
ORIG_PWD="$PWD"
FILE="$(readlink -f -- "$FILE")"
[ -z "$IDENTITY" ] || IDENTITY="$(readlink -f -- "$IDENTITY")"
cd /
if [ -z "$DASH_ROOT" ] && [ "$(id -u)" -ne 0 ]; then
  die "run as root: sudo $0 $FILE"
fi

DATA="${DASH_DATA_DIR:-$(rp "$DATA_DIR_ABS")}"
export DASH_DATA_DIR="$DATA"
BACKUPS="$DATA/backups"
PARENT="$(dirname -- "$DATA")"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ASIDE="$PARENT/dashboard-pre-restore-$STAMP"
FAILED="$PARENT/dashboard-restore-failed-$STAMP"
STAGE=""
ARMED=0
MOVED_ASIDE=()
PLACED=()

# Printed whenever something goes wrong after the stop. It lists only what was really done so far.
print_goback() {
  local f
  {
    echo
    echo "The restore did not finish."
    if [ "${#MOVED_ASIDE[@]}" -gt 0 ]; then
      echo "The previous data was moved to $ASIDE."
    else
      echo "Nothing of the previous data was moved."
    fi
    echo "To go back to the previous state, run these lines one at a time:"
    echo "  sudo systemctl stop dashboard.service"
    if [ "${#PLACED[@]}" -gt 0 ]; then
      echo "  sudo mkdir -p '$FAILED'"
      for f in "${PLACED[@]}"; do
        echo "  sudo mv -T '$DATA/$f' '$FAILED/$f'"
        if [ "$f" = dashboard.sqlite ]; then
          echo "  sudo mv -T '$DATA/dashboard.sqlite-wal' '$FAILED/dashboard.sqlite-wal'   # may not exist"
          echo "  sudo mv -T '$DATA/dashboard.sqlite-shm' '$FAILED/dashboard.sqlite-shm'   # may not exist"
        fi
      done
    fi
    for f in "${MOVED_ASIDE[@]}"; do
      echo "  sudo mv -T '$ASIDE/$f' '$DATA/$f'"
    done
    echo "  sudo systemctl start dashboard.service"
  } >&2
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

# The same lock as the nightly backup, taken on the backups directory itself (read-only open): a backup must not
# run while the database is swapped, and there is no lock file that a planted link could redirect root to.
if [ "$DASH_DRY_RUN" != 1 ]; then
  [ -d "$BACKUPS" ] && [ ! -L "$BACKUPS" ] || die "$BACKUPS is not a directory"
  exec 9<"$BACKUPS"
  flock -n 9 || die "a backup is running; try again in a few minutes"
fi

if [ "$DASH_DRY_RUN" = 1 ]; then
  echo "+ (unpack $FILE into a staging directory and verify it)"
  echo "+ (stop dashboard.service, move the current database and blobs to $ASIDE)"
  echo "+ (put the restored database and blobs in $DATA, start dashboard.service, health check)"
  exit 0
fi

# Staging in the root-owned parent (same file system, so the final moves are renames). mktemp -d creates a new
# directory with a random name, mode 0700, owned by root; nobody else can write into or swap it.
STAGE="$(mktemp -d "$PARENT/.dashboard-restore-stage.XXXXXX")"
# The archive is read from its given place exactly once (decrypted or copied into staging). Every check and the
# extraction below read that root-owned copy, so a file swapped in the service user's backups/ directory between
# the check and the extraction cannot slip past the checks.
ARCHIVE="$STAGE/archive.tar.zst"

if [[ $FILE == *.age ]]; then
  if [ -z "$IDENTITY" ]; then
    [ -t 0 ] || die "the archive is encrypted: pass the age identity file with --identity <file>"
    read -r -p "Path of the age identity file: " IDENTITY
    # a typed relative path is relative to where the caller started, not to /
    IDENTITY="$(cd "$ORIG_PWD" && readlink -f -- "$IDENTITY")"
  fi
  [ -r "$IDENTITY" ] || die "cannot read the identity file $IDENTITY"
  log "decrypting"
  age -d -i "$IDENTITY" -o "$ARCHIVE" "$FILE" || die "decryption failed (wrong identity?)"
else
  cat -- "$FILE" >"$ARCHIVE" || die "cannot copy $FILE into the staging directory"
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
[ -f "$STAGE/x/dashboard.sqlite" ] && [ ! -L "$STAGE/x/dashboard.sqlite" ] || die "the archive has no dashboard.sqlite"
dash_cli verify "$STAGE/x/dashboard.sqlite" >/dev/null || die "the database in the archive failed its integrity check; nothing was changed."
log "archive verified"

# Owner and mode are set in staging (root's own directory), so that after the stop only renames remain.
chmod 0640 "$STAGE/x/dashboard.sqlite"
chown -h "$APP_USER:$APP_USER" "$STAGE/x/dashboard.sqlite"
if [ -d "$STAGE/x/blobs" ]; then
  find "$STAGE/x/blobs" -type d -exec chmod 0750 {} +
  find "$STAGE/x/blobs" -type f -exec chmod 0600 {} +
  chown -R -h "$APP_USER:$APP_USER" "$STAGE/x/blobs"
fi

log "stopping dashboard.service"
ARMED=1
systemctl stop dashboard.service

log "moving the current data aside to $ASIDE"
mkdir -m 0700 "$ASIDE"
# -T: the destination is always the exact name, never "inside" something that is there. A link planted by the
# service user at one of these names is renamed itself, never followed.
for f in dashboard.sqlite dashboard.sqlite-wal dashboard.sqlite-shm blobs; do
  if [ -e "$DATA/$f" ] || [ -L "$DATA/$f" ]; then
    mv -T -- "$DATA/$f" "$ASIDE/$f"
    MOVED_ASIDE+=("$f")
  fi
done
mv -T -- "$STAGE/x/dashboard.sqlite" "$DATA/dashboard.sqlite"
PLACED+=(dashboard.sqlite)
if [ -d "$STAGE/x/blobs" ]; then
  mv -T -- "$STAGE/x/blobs" "$DATA/blobs"
  PLACED+=(blobs)
fi

log "starting dashboard.service"
systemctl start dashboard.service
wait_for_health || die "the restored data did not come up healthy (see the commands below)."
ARMED=0

log "restored from $FILE"
echo "  The previous data is kept in $ASIDE (delete it once you are sure)."
echo "  Secrets (passwords for external services) need the secret.key that was in use when they were saved."
