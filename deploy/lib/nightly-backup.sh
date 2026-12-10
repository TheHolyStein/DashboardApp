# shellcheck shell=bash
# Step 10: nightly backup service and timer (plan 08). Source only.

BACKUP_UNITS=(dashboard-backup.service dashboard-backup.timer)

install_nightly_backup() {
  local u changed=0 dropin dropdir mount_path=""
  # shellcheck source=../backup/env.sh
  . "$DEPLOY_DIR/backup/env.sh"
  for u in "${BACKUP_UNITS[@]}"; do
    install_file "$DEPLOY_DIR/systemd/$u" "$(rp "$SYSTEMD_DIR_ABS/$u")" 0644 root root
    [ "$FILE_CHANGED" = 1 ] && changed=1
  done

  # A mounted-path target needs write access through the sandbox: generate the drop-in from backup.env.
  dropdir="$(rp "$SYSTEMD_DIR_ABS/dashboard-backup.service.d")"
  dropin="$dropdir/mount.conf"
  if load_backup_env 2>/dev/null && [ "$BACKUP_TARGET" = path ]; then
    mount_path="$BACKUP_MOUNT_PATH"
  fi
  if [ -n "$mount_path" ]; then
    [ -d "$(rp "$mount_path")" ] || warn "backup target $mount_path does not exist yet; the backup will fail until the NAS is mounted there."
    make_tmp
    printf '[Service]\nReadWritePaths=%s\n' "$mount_path" >"$TMP_DIR/mount.conf"
    install_file "$TMP_DIR/mount.conf" "$dropin" 0644 root root
    [ "$FILE_CHANGED" = 1 ] && changed=1
  elif [ -e "$dropin" ]; then
    log "backup target is no longer a mounted path: removing $dropin"
    run rm -f -- "$dropin"
    changed=1
    CHANGED=1
  fi

  if [ "$changed" = 1 ]; then
    run systemctl daemon-reload
  fi
  if ! systemctl is-enabled --quiet dashboard-backup.timer 2>/dev/null; then
    run systemctl enable --now dashboard-backup.timer
    CHANGED=1
  fi
}
