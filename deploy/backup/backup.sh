#!/usr/bin/env bash
# Nightly backup. Started by dashboard-backup.timer as user dashboard; can also be run by hand:
#
#   sudo -u dashboard /opt/dashboard/deploy/backup/backup.sh
#
# One archive per run: backups/dash-<UTC stamp>.tar.zst holding a verified copy of the database and the blobs
# directory (never secret.key). With a target in /etc/dashboard/backup.env the archive is also encrypted with
# age and copied off the box. Failures exit non-zero and notify the admins (critical).
# Test seams: DASH_ROOT, DASH_DRY_RUN (print the plan, change nothing), DASH_BACKUP_ENV, DASH_BACKUP_CLI.
set -euo pipefail
umask 077

BACKUP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
DEPLOY_DIR="$(dirname -- "$BACKUP_DIR")"
# shellcheck source=../lib/common.sh
. "$DEPLOY_DIR/lib/common.sh"
# shellcheck source=env.sh
. "$BACKUP_DIR/env.sh"

DATA="${DASH_DATA_DIR:-$(rp "$DATA_DIR_ABS")}"
export DASH_DATA_DIR="$DATA"
BACKUPS="$DATA/backups"
STEP="starting"
WORK=""
NOTIFIED=0

on_exit() {
  local rc=$?
  trap - EXIT
  [ -z "$WORK" ] || rm -rf -- "$WORK"
  if [ "$rc" -ne 0 ] && [ "$DASH_DRY_RUN" != 1 ] && [ "$NOTIFIED" = 0 ]; then
    NOTIFIED=1
    echo "backup FAILED during: $STEP" >&2
    dash_cli notify "Backup failed" "The nightly backup failed during: $STEP. Details: journalctl -u dashboard-backup.service" ||
      echo "could not write the failure notice (database not reachable?)" >&2
  fi
  exit "$rc"
}
trap on_exit EXIT

step() {
  STEP="$1"
  log "$1"
}

load_backup_env || die "invalid backup.env"
if [ -n "$BACKUP_TARGET" ]; then
  [ -n "$BACKUP_AGE_RECIPIENT" ] || die "backup.env sets BACKUP_TARGET but no BACKUP_AGE_RECIPIENT: nothing leaves the box unencrypted."
  case "$BACKUP_TARGET" in
    rsync) [ -n "$BACKUP_RSYNC_DEST" ] && [ -n "$BACKUP_SSH_KEY" ] && [ -n "$BACKUP_KNOWN_HOSTS" ] ||
      die "target rsync needs BACKUP_RSYNC_DEST, BACKUP_SSH_KEY and BACKUP_KNOWN_HOSTS in backup.env." ;;
    path) [ -n "$BACKUP_MOUNT_PATH" ] || die "target path needs BACKUP_MOUNT_PATH in backup.env." ;;
  esac
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE="dash-$STAMP.tar.zst"

if [ "$DASH_DRY_RUN" = 1 ]; then
  echo "+ (backup $DATA/dashboard.sqlite and $DATA/blobs into $BACKUPS/$ARCHIVE; secret.key excluded)"
  [ -z "$BACKUP_TARGET" ] || echo "+ (encrypt to $BACKUP_AGE_RECIPIENT and copy off the box, target $BACKUP_TARGET)"
  echo "+ (prune local backups: 7 daily, 4 weekly)"
  exit 0
fi

[ -d "$BACKUPS" ] || die "$BACKUPS does not exist (run install.sh first)"

# One run at a time. The lock file is ours; stale temporary files are cleaned only while holding the lock.
exec 9>"$BACKUPS/.lock"
flock -n 9 || die "another backup or restore is running"
find "$BACKUPS" -maxdepth 1 \( -name '.work.*' -o -name '.dash-*.tmp' \) -exec rm -rf -- {} +

WORK="$(mktemp -d "$BACKUPS/.work.XXXXXX")"
mkdir "$WORK/stage"

step "database copy and integrity check"
dash_cli create "$WORK/stage" >/dev/null

step "archive"
TMP_ARCHIVE="$BACKUPS/.dash-$STAMP.tar.zst.tmp"
tar_args=(-C "$WORK/stage" dashboard.sqlite)
[ -d "$DATA/blobs" ] && tar_args+=(-C "$DATA" blobs)
# secret.key is excluded explicitly: in development the config directory lives inside the data directory.
tar --exclude=secret.key -cf - "${tar_args[@]}" | nice zstd -q -T1 -o "$TMP_ARCHIVE"
zstd -t -q "$TMP_ARCHIVE"
if zstd -dc "$TMP_ARCHIVE" | tar -tf - | grep -q '\(^\|/\)secret\.key$'; then
  rm -f -- "$TMP_ARCHIVE"
  die "the archive would contain secret.key; refusing."
fi
mv -- "$TMP_ARCHIVE" "$BACKUPS/$ARCHIVE"
log "local backup: $BACKUPS/$ARCHIVE"

ssh_cmd() {
  printf 'ssh -F /dev/null -i %s -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=%s -o GlobalKnownHostsFile=/dev/null' \
    "$BACKUP_SSH_KEY" "$BACKUP_KNOWN_HOSTS"
}

# Names that match our pattern, one per line, from stdin.
only_ours() { grep -E "$BACKUP_NAME_RE" || true; }

offbox_rsync() {
  local enc="$1" list victims=() n
  rsync -t -e "$(ssh_cmd)" -- "$enc" "$BACKUP_RSYNC_DEST"
  step "off-box retention (rsync)"
  # --list-only prints "perms size date time name"; our names contain no spaces.
  list="$(rsync -e "$(ssh_cmd)" --list-only -- "$BACKUP_RSYNC_DEST" | awk '{print $NF}' | only_ours)"
  mapfile -t victims < <(printf '%s\n' "$list" | dash_cli prune-remote | only_ours)
  if [ "${#victims[@]}" -gt 0 ]; then
    # A restricted rsync-only account cannot run rm. Syncing an empty directory with --delete removes exactly
    # the files named by the include rules; the exclude of everything else protects all other files.
    mkdir "$WORK/empty"
    local filters=()
    for n in "${victims[@]}"; do filters+=("--include=$n"); done
    rsync -r --delete "${filters[@]}" --exclude='*' -e "$(ssh_cmd)" -- "$WORK/empty/" "$BACKUP_RSYNC_DEST"
    log "removed ${#victims[@]} expired remote copies"
  fi
}

offbox_path() {
  local enc="$1" name n victims=()
  name="$(basename "$enc")"
  mountpoint -q -- "$BACKUP_MOUNT_PATH" || die "$BACKUP_MOUNT_PATH is not a mount point (NAS not mounted?); not copying there."
  cp -- "$enc" "$BACKUP_MOUNT_PATH/.$name.tmp"
  mv -- "$BACKUP_MOUNT_PATH/.$name.tmp" "$BACKUP_MOUNT_PATH/$name"
  step "off-box retention (mounted path)"
  mapfile -t victims < <(ls -1 -- "$BACKUP_MOUNT_PATH" | only_ours | dash_cli prune-remote | only_ours)
  for n in "${victims[@]}"; do
    [ -n "$n" ] && rm -f -- "$BACKUP_MOUNT_PATH/$n"
  done
}

offbox() {
  local enc
  step "encrypt"
  enc="$WORK/$ARCHIVE.age"
  age -r "$BACKUP_AGE_RECIPIENT" -o "$enc" "$BACKUPS/$ARCHIVE"
  [ -s "$enc" ] || die "age produced no output"
  step "off-box copy ($BACKUP_TARGET)"
  case "$BACKUP_TARGET" in
    rsync) offbox_rsync "$enc" ;;
    path) offbox_path "$enc" ;;
  esac
}

# The local archive is verified and good at this point. If only the off-box copy fails, local retention still
# runs (a long NAS outage must not fill the disk), the remote side is never pruned (that happens only after a
# successful copy, inside offbox), and the run still ends non-zero with a notice.
OFFBOX_FAILED=0
if [ -n "$BACKUP_TARGET" ]; then
  # not `if ! (offbox)`: errexit is ignored inside a command tested by if
  set +e
  (set -e; offbox)
  [ $? -eq 0 ] || OFFBOX_FAILED=1
  set -e
fi

step "local retention"
dash_cli prune >/dev/null
if [ "$OFFBOX_FAILED" = 1 ]; then
  STEP="off-box copy ($BACKUP_TARGET); the local backup $ARCHIVE is kept and good"
  exit 1
fi
log "backup finished"
