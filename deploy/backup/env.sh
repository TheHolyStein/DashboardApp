# shellcheck shell=bash
# Shared by backup.sh, restore.sh and deploy/lib/nightly-backup.sh. Source only.
#
# /etc/dashboard/backup.env (root:dashboard 0640) is read as plain KEY=value lines: nothing is sourced or
# evaluated, unknown keys are ignored, values are checked against a strict pattern.
#
#   BACKUP_TARGET=rsync | path          (unset or empty: local backups only)
#   BACKUP_AGE_RECIPIENT=age1...        (required when a target is set: nothing leaves the box unencrypted)
#   BACKUP_RSYNC_DEST=user@host:dir/    (target rsync)
#   BACKUP_SSH_KEY=/etc/dashboard/backup_key
#   BACKUP_KNOWN_HOSTS=/etc/dashboard/backup_known_hosts
#   BACKUP_MOUNT_PATH=/mnt/nas/dashboard   (target path; needs the marker file .dashboard-backup-target and must be
#                                           on another file system than /var/lib/dashboard)

BACKUP_ENV_FILE="${DASH_BACKUP_ENV:-}"

# load_backup_env [file]: sets BACKUP_* variables (empty when absent). Returns 1 with a message on a bad value.
load_backup_env() {
  local file="${1:-${BACKUP_ENV_FILE:-$(rp /etc/dashboard/backup.env)}}" line key val
  BACKUP_TARGET="" BACKUP_AGE_RECIPIENT="" BACKUP_RSYNC_DEST="" BACKUP_SSH_KEY="" BACKUP_KNOWN_HOSTS="" BACKUP_MOUNT_PATH=""
  # No file at all means no target. A file that exists but cannot be read is an error: otherwise a wrong
  # owner or mode would silently turn into "local backups only" and nothing would ever reach the NAS.
  [ -e "$file" ] || return 0
  if [ ! -r "$file" ]; then
    echo "backup.env: $file exists but cannot be read by $(id -un) (owner/mode?)" >&2
    return 1
  fi
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ $line =~ ^[[:space:]]*([A-Z_]+)=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"
      if [[ $val =~ ^\"(.*)\"$ || $val =~ ^\'(.*)\'$ ]]; then val="${BASH_REMATCH[1]}"; fi
      case "$key" in
        BACKUP_TARGET | BACKUP_AGE_RECIPIENT | BACKUP_RSYNC_DEST | BACKUP_SSH_KEY | BACKUP_KNOWN_HOSTS | BACKUP_MOUNT_PATH)
          printf -v "$key" '%s' "$val"
          ;;
      esac
    fi
  done <"$file"
  local abs='^/[A-Za-z0-9._/-]+$'
  case "$BACKUP_TARGET" in '' | none | rsync | path) ;; *)
    echo "backup.env: BACKUP_TARGET must be rsync or path (got '$BACKUP_TARGET')" >&2
    return 1
    ;;
  esac
  [ "$BACKUP_TARGET" = none ] && BACKUP_TARGET=""
  if [ -n "$BACKUP_AGE_RECIPIENT" ] && ! [[ $BACKUP_AGE_RECIPIENT =~ ^age1[a-z0-9]+$ ]]; then
    echo "backup.env: BACKUP_AGE_RECIPIENT must be an age public key (age1...)" >&2
    return 1
  fi
  if [ -n "$BACKUP_RSYNC_DEST" ] && ! [[ $BACKUP_RSYNC_DEST =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+:[A-Za-z0-9._/~-]+$ ]]; then
    echo "backup.env: BACKUP_RSYNC_DEST must look like user@host:directory/" >&2
    return 1
  fi
  # A destination without a trailing slash could make rsync write ONE file of that name, replaced every night.
  if [ -n "$BACKUP_RSYNC_DEST" ] && [[ $BACKUP_RSYNC_DEST != */ ]]; then BACKUP_RSYNC_DEST="$BACKUP_RSYNC_DEST/"; fi
  local p
  for p in BACKUP_SSH_KEY BACKUP_KNOWN_HOSTS BACKUP_MOUNT_PATH; do
    if [ -n "${!p}" ] && ! [[ ${!p} =~ $abs ]]; then
      echo "backup.env: $p must be an absolute path without spaces or special characters" >&2
      return 1
    fi
  done
  return 0
}

# Name of one of our archives (local or off-box): dash-<UTC stamp>.tar.zst[.age]
BACKUP_NAME_RE='^dash-[0-9]{8}T[0-9]{6}Z\.tar\.zst(\.age)?$'

# dash_cli <backup command> ...: the TypeScript half. DASH_BACKUP_CLI replaces it in tests.
dash_cli() {
  if [ -n "${DASH_BACKUP_CLI:-}" ]; then
    "$DASH_BACKUP_CLI" "$@"
  else
    node "$(rp "$APP_DIR_ABS")/apps/server/dist/cli.js" backup "$@"
  fi
}
