# shellcheck shell=bash
# Shared helpers for deploy/install.sh and deploy/ufw.sh. Source only; do not execute.
#
# Test seams:
#   DASH_ROOT     filesystem prefix for every path the scripts write (default: empty = real system)
#   DASH_DRY_RUN  1 = mutating commands are printed instead of run

DASH_ROOT="${DASH_ROOT:-}"
DASH_DRY_RUN="${DASH_DRY_RUN:-0}"

APP_USER=dashboard
APP_DIR_ABS=/opt/dashboard
DATA_DIR_ABS=/var/lib/dashboard
CONF_DIR_ABS=/etc/dashboard
DASH_PORT_VALUE=8787
# Second HTTPS port on the Tailscale address: launcher apps run on their own origin (docs/security/review-v1.md F-1).
APPS_PORT_VALUE="${DASH_APPS_PORT:-8443}"
case "$APPS_PORT_VALUE" in
  '' | *[!0-9]*) printf 'ERROR: DASH_APPS_PORT must be a number (got "%s").\n' "$APPS_PORT_VALUE" >&2; exit 1 ;;
esac

# Set to 1 by any step that changed the system; steps decide on restarts with it.
CHANGED=0

rp() { printf '%s%s' "$DASH_ROOT" "$1"; }

log() { printf '==> %s\n' "$*"; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }
die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

# Run a mutating command, or print it in dry-run mode.
run() {
  if [ "$DASH_DRY_RUN" = 1 ]; then
    printf '+'
    printf ' %q' "$@"
    printf '\n'
    return 0
  fi
  "$@"
}

TMP_DIR=""
make_tmp() {
  if [ -z "$TMP_DIR" ]; then
    TMP_DIR="$(mktemp -d)"
  fi
}
cleanup_tmp() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf -- "$TMP_DIR"
  fi
}

# ensure_dir <path> <mode> <owner> <group>: create or fix; no-op when already right.
ensure_dir() {
  local path="$1" mode="$2" owner="$3" group="$4" cur
  if [ -d "$path" ]; then
    cur="$(stat -c '%a %U %G' "$path")"
    if [ "$cur" = "${mode#0} $owner $group" ]; then
      return 0
    fi
  fi
  log "directory $path ($mode $owner:$group)"
  run install -d -m "$mode" -o "$owner" -g "$group" "$path"
  CHANGED=1
}

# install_file <src> <dest> <mode> <owner> <group>: copy only when content or mode differs.
# Sets CHANGED and FILE_CHANGED=1 when it wrote.
FILE_CHANGED=0
install_file() {
  local src="$1" dest="$2" mode="$3" owner="$4" group="$5"
  FILE_CHANGED=0
  if [ -f "$dest" ] && cmp -s -- "$src" "$dest" &&
    [ "$(stat -c '%a %U %G' "$dest")" = "${mode#0} $owner $group" ]; then
    return 0
  fi
  log "install $dest"
  run install -D -m "$mode" -o "$owner" -g "$group" "$src" "$dest"
  CHANGED=1
  FILE_CHANGED=1
}

# Read the pnpm version from the root package.json "packageManager" field.
package_manager_version() {
  sed -n 's/.*"packageManager"[[:space:]]*:[[:space:]]*"pnpm@\([0-9][^"+]*\).*/\1/p' "$1/package.json" | head -n 1
}

package_version() {
  sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1/package.json" | head -n 1
}

# fix_owner_mode <path> <mode> <owner> <group> [<alt-mode> <alt-owner> <alt-group>]
# Accepted states are the primary one and the optional alternative; a file already in an
# accepted state is left alone (a tighter, valid state is never loosened). Anything else is
# corrected to the primary state. The contents are never touched. A symbolic link is refused.
fix_owner_mode() {
  local path="$1" mode="$2" owner="$3" group="$4" cur
  # chown/chmod would follow a link and change whatever it points at.
  [ ! -L "$path" ] || die "$path is a symbolic link; refusing to change owner or mode through it. Replace it with a regular file."
  cur="$(stat -c '%a %U %G' "$path")"
  if [ "$cur" = "${mode#0} $owner $group" ]; then
    return 0
  fi
  if [ "$#" -ge 7 ] && [ "$cur" = "${5#0} $6 $7" ]; then
    return 0
  fi
  log "correcting owner/mode of $path from '$cur' to $owner:$group $mode"
  run chown "$owner:$group" "$path"
  run chmod "$mode" "$path"
  CHANGED=1
}
