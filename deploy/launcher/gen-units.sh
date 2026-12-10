# shellcheck shell=bash
# Launcher apps (plan 08): turns /etc/dashboard/launcher.yaml into systemd units, Caddy snippets, start/stop
# scripts and a polkit rule, and removes what belongs to apps that are gone. Source it (install.sh does, through
# deploy/lib/launcher.sh) and call gen_launcher_units; it can also be run directly: sudo gen-units.sh
#
# Test seams (besides DASH_ROOT / DASH_DRY_RUN): DASH_LAUNCHER_RENDER = command that takes <yaml> <outdir> instead
# of `node <checkout>/apps/server/dist/cli.js launcher:render`.
#
# Order matters: validate everything (the render step and the users) first; only then touch the system. An
# invalid file stops the install here with the reasons printed, before anything of the launcher is changed.

LAUNCHER_YAML_ABS=/etc/dashboard/launcher.yaml
LAUNCHER_LIB_ABS=/usr/local/lib/dashboard-launcher
LAUNCHER_CADDY_DIR_ABS=/etc/caddy/dashboard-apps
LAUNCHER_UNIT_DIR_ABS=/etc/systemd/system
LAUNCHER_POLKIT_ABS=/etc/polkit-1/rules.d/90-dashboard-launcher.rules
LAUNCHER_USER_COMMENT="Dashboard launcher app"
LAUNCHER_MARK="Managed by dashboard install.sh"

launcher_render() {
  local yaml="$1" out="$2"
  if [ -n "${DASH_LAUNCHER_RENDER:-}" ]; then
    # shellcheck disable=SC2086 # the seam is a command line
    $DASH_LAUNCHER_RENDER "$yaml" "$out"
  else
    node "$APP_DIR/apps/server/dist/cli.js" launcher:render "$yaml" "$out"
  fi
}

# An existing user is acceptable only when this installer created it for an app.
launcher_check_user() {
  local user="$1" entry uid gecos
  entry="$(getent passwd "$user" 2>/dev/null || true)"
  if [ -z "$entry" ]; then
    # useradd --user-group would fail or share a foreign group: refuse a name whose group already exists
    if [ -n "$(getent group "$user" 2>/dev/null || true)" ]; then
      die "launcher.yaml: a group named '$user' already exists; use another user name. Nothing was changed."
    fi
    return 0
  fi
  uid="$(printf '%s' "$entry" | cut -d: -f3)"
  gecos="$(printf '%s' "$entry" | cut -d: -f5)"
  if [ "$uid" -ge 1000 ] 2>/dev/null; then
    die "launcher.yaml: user '$user' is an existing login user (uid $uid); use a dedicated system user. Nothing was changed."
  fi
  if [ "${gecos%%,*}" != "$LAUNCHER_USER_COMMENT" ]; then
    die "launcher.yaml: user '$user' exists but was not created for a launcher app; use a new name. Nothing was changed."
  fi
}

# launcher_remove_stale <dir> <glob> <keep-file-with-names> : removes managed files not listed. Sets LAUNCHER_REMOVED.
launcher_remove_file() {
  local f="$1"
  [ -e "$f" ] || return 0
  log "removing $f"
  run rm -f -- "$f"
  CHANGED=1
  LAUNCHER_REMOVED=1
}

# The server reads launcher.yaml once at start (access lists, app list). `launcher.applied` remembers which file
# content the running server was started with. A difference sets UNITS_CHANGED, so install.sh restarts
# dashboard.service, but the marker is only updated by launcher_commit_applied AFTER that restart succeeded: an
# install that dies in between (Caddy, firewall) finds the difference again on the next run and retries.
LAUNCHER_PENDING=""
launcher_track_config() {
  local yaml="$1" marker sum cur=""
  marker="$(rp "$CONF_DIR_ABS/launcher.applied")"
  LAUNCHER_PENDING=""
  if [ -f "$yaml" ]; then
    sum="$(sha256sum <"$yaml" | cut -d' ' -f1)"
    printf '%s\n' "$sum" >"$TMP_DIR/launcher.applied"
    [ -f "$marker" ] && cur="$(cat "$marker")"
    if [ "$cur" != "$sum" ]; then
      LAUNCHER_PENDING=write
      UNITS_CHANGED=1
    fi
  elif [ -f "$marker" ]; then
    LAUNCHER_PENDING=remove
    UNITS_CHANGED=1
  fi
  return 0
}

# Call after `systemctl restart dashboard.service` succeeded.
launcher_commit_applied() {
  local marker
  marker="$(rp "$CONF_DIR_ABS/launcher.applied")"
  case "$LAUNCHER_PENDING" in
    write) install_file "$TMP_DIR/launcher.applied" "$marker" 0644 root root ;;
    remove) launcher_remove_file "$marker" ;;
  esac
  LAUNCHER_PENDING=""
  return 0
}

gen_launcher_units() {
  local yaml out id user workdir f unit_dir caddy_dir lib_dir keep_ids=" " unit_changed=0 e
  LAUNCHER_REMOVED=0
  yaml="$(rp "$LAUNCHER_YAML_ABS")"
  unit_dir="$(rp "$LAUNCHER_UNIT_DIR_ABS")"
  caddy_dir="$(rp "$LAUNCHER_CADDY_DIR_ABS")"
  lib_dir="$(rp "$LAUNCHER_LIB_ABS")"
  make_tmp
  out="$TMP_DIR/launcher"
  rm -rf -- "$out"
  mkdir -p "$out"

  if [ -f "$yaml" ]; then
    launcher_render "$yaml" "$out" || die "$yaml is invalid (see above). Fix it and run install.sh again; nothing of the launcher was changed."
  else
    : >"$out/apps.tsv"
  fi

  # 1. validate the users before any change
  while IFS=$'\t' read -r id user workdir; do
    [ -n "$id" ] || continue
    launcher_check_user "$user"
    keep_ids+="$id "
  done <"$out/apps.tsv"

  # 2. apply
  if [ "$keep_ids" != " " ]; then
    ensure_dir "$lib_dir" 0755 root root
  fi
  while IFS=$'\t' read -r id user workdir; do
    [ -n "$id" ] || continue
    if ! getent passwd "$user" >/dev/null 2>&1; then
      log "creating system user $user for launcher app $id"
      run useradd --system --user-group --no-create-home --home-dir "$workdir" --shell /usr/sbin/nologin \
        --comment "$LAUNCHER_USER_COMMENT" "$user"
      CHANGED=1
    fi
    if [ ! -d "$(rp "$workdir")" ]; then
      warn "launcher app $id: $workdir does not exist yet; its unit fails to start until it does."
    fi
    install_file "$out/scripts/$id.start.sh" "$lib_dir/$id.start.sh" 0755 root root
    if [ -f "$out/scripts/$id.stop.sh" ]; then
      install_file "$out/scripts/$id.stop.sh" "$lib_dir/$id.stop.sh" 0755 root root
    else
      launcher_remove_file "$lib_dir/$id.stop.sh"
    fi
    install_file "$out/units/dashboard-app-$id.service" "$unit_dir/dashboard-app-$id.service" 0644 root root
    [ "$FILE_CHANGED" = 1 ] && unit_changed=1
    install_file "$out/caddy/$id.caddy" "$caddy_dir/$id.caddy" 0644 root root
    [ "$FILE_CHANGED" = 1 ] && CADDY_CHANGED=1
  done <"$out/apps.tsv"

  if [ -f "$out/polkit/90-dashboard-launcher.rules" ]; then
    install_file "$out/polkit/90-dashboard-launcher.rules" "$(rp "$LAUNCHER_POLKIT_ABS")" 0644 root root
  else
    launcher_remove_file "$(rp "$LAUNCHER_POLKIT_ABS")"
  fi

  # 3. remove what belongs to apps that are gone (stop the unit first)
  for f in "$unit_dir"/dashboard-app-*.service; do
    [ -e "$f" ] || continue
    e="${f##*/dashboard-app-}"
    id="${e%.service}"
    case "$keep_ids" in *" $id "*) continue ;; esac
    grep -q "$LAUNCHER_MARK" "$f" || continue
    log "launcher app $id was removed from launcher.yaml: stopping and removing its unit"
    run systemctl stop "dashboard-app-$id.service" || true
    launcher_remove_file "$f"
    unit_changed=1
  done
  for f in "$caddy_dir"/*.caddy; do
    [ -e "$f" ] || continue
    id="${f##*/}"
    id="${id%.caddy}"
    case "$keep_ids" in *" $id "*) continue ;; esac
    grep -q "$LAUNCHER_MARK" "$f" || continue
    launcher_remove_file "$f"
    CADDY_CHANGED=1
  done
  for f in "$lib_dir"/*.sh; do
    [ -e "$f" ] || continue
    id="${f##*/}"
    id="${id%.*.sh}"
    case "$keep_ids" in *" $id "*) continue ;; esac
    launcher_remove_file "$f"
  done

  launcher_track_config "$yaml"

  if [ "$unit_changed" = 1 ]; then
    # UNITS_CHANGED is not set: it restarts dashboard.service, which a launcher app change does not need.
    run systemctl daemon-reload
  fi
}

# Run directly (not sourced): same steps, standalone.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  set -euo pipefail
  DEPLOY_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
  # shellcheck source=../lib/common.sh
  . "$DEPLOY_DIR/lib/common.sh"
  APP_DIR="$(rp "$APP_DIR_ABS")"
  CADDY_CHANGED=0
  trap cleanup_tmp EXIT
  UNITS_CHANGED=0
  gen_launcher_units
  if [ "$UNITS_CHANGED" = 1 ]; then
    # standalone there is no install.sh step 11: restart the dashboard here so the new config applies
    run systemctl restart dashboard.service
    launcher_commit_applied
  fi
  if [ "$CADDY_CHANGED" = 1 ]; then
    echo "Caddy snippets changed: run install.sh (or: systemctl restart caddy.service) to apply them."
  fi
fi
