#!/usr/bin/env bats
# Nightly backup, off-box copy and restore. Runs without root (age, rsync, systemctl, chown, curl and mountpoint
# are stubs; sqlite3, tar, zstd and flock are real). The TypeScript half is replaced by a small stub CLI built on
# the sqlite3 shell; the real one is covered by apps/server/test/core/backup.test.ts.

DEPLOY_SRC="$(cd "$BATS_TEST_DIRNAME/.." && pwd -P)"

setup() {
  ROOT="$BATS_TEST_TMPDIR/root"
  BIN="$BATS_TEST_TMPDIR/bin"
  STATE="$BATS_TEST_TMPDIR/state"
  CALLS="$BATS_TEST_TMPDIR/calls.log"
  DATA="$ROOT/var/lib/dashboard"
  CONF="$ROOT/etc/dashboard"
  mkdir -p "$BIN" "$STATE/nas" "$DATA/backups" "$DATA/config" "$CONF"
  : >"$CALLS"

  sqlite3 "$DATA/dashboard.sqlite" "CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('original');"
  mkdir -p "$DATA/blobs/mod"
  echo "blob-original" >"$DATA/blobs/mod/abc"
  # the dangerous files: inside the data directory, as in development
  head -c 32 /dev/urandom >"$DATA/config/secret.key"
  echo "not-a-key" >"$DATA/blobs/mod/secret.key"

  cat >"$BIN/cli" <<'EOS'
#!/bin/sh
echo "cli $*" >>"$CALLS"
case "$1" in
  create) [ -f "$DASH_DATA_DIR/dashboard.sqlite" ] && sqlite3 "$DASH_DATA_DIR/dashboard.sqlite" ".backup '$2/dashboard.sqlite'" && echo "$2/dashboard.sqlite" ;;
  verify) [ "$(sqlite3 "$2" 'PRAGMA integrity_check' 2>/dev/null)" = ok ] ;;
  prune) ;;
  prune-remote) cat >"$STATE/remote-list" ;;
  notify) echo "$*" >>"$STATE/notices" ;;
esac
EOS
  stub_plain age 'out=""; in=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; -r|-i) shift ;; -d) ;; *) in="$1" ;; esac; shift; done
[ -z "${STUB_AGE_FAIL:-}" ] || exit 1
cp "$in" "$out"'
  stub_plain rsync '[ -z "${STUB_RSYNC_FAIL:-}" ] || exit 23
case " $* " in
  *" --list-only "*) ls -1 "$STATE/nas" | sed "s/^/-rw------- 10 2026\/12\/10 03:30:00 /" ;;
  *" --delete "*) for a; do case "$a" in --include=*) rm -f "$STATE/nas/${a#--include=}" ;; esac; done ;;
  *) f=""; for a; do [ -f "$a" ] && f="$a"; done; cp "$f" "$STATE/nas/" ;;
esac'
  stub_plain systemctl 'true'
  stub_plain chown 'true'
  stub_plain curl '[ -z "${STUB_HEALTH_FAIL:-}" ]'
  stub_plain mountpoint '[ -z "${STUB_NOT_MOUNTED:-}" ]'
  chmod +x "$BIN/cli"
  export CALLS STATE
}

stub_plain() {
  { echo '#!/bin/sh'; echo "echo \"$1 \$*\" >>\"$CALLS\""; echo "$2"; } >"$BIN/$1"
  chmod +x "$BIN/$1"
}

run_backup() {
  DASH_ROOT="$ROOT" PATH="$BIN:$PATH" DASH_BACKUP_CLI="$BIN/cli" CALLS="$CALLS" STATE="$STATE" \
    run bash "$DEPLOY_SRC/backup/backup.sh"
}

run_restore() {
  DASH_ROOT="$ROOT" PATH="$BIN:$PATH" DASH_BACKUP_CLI="$BIN/cli" CALLS="$CALLS" STATE="$STATE" DASH_HEALTH_TIMEOUT=2 \
    run bash "$DEPLOY_SRC/backup/restore.sh" "$@"
}

archives() { ls "$DATA/backups" | grep -E '^dash-[0-9]{8}T[0-9]{6}Z\.tar\.zst$' || true; }

@test "backup without target config succeeds locally" {
  run_backup
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(archives | wc -l)" -eq 1 ]
  # nothing temporary is left behind, nothing left the box
  [ -z "$(ls -A "$DATA/backups" | grep -E '^\.(work|dash)' | grep -v '^\.lock$' || true)" ]
  ! grep -q '^rsync\|^age' "$CALLS"
  grep -q '^cli prune' "$CALLS"
  zstd -dc "$DATA/backups/$(archives)" | tar -tf - | grep -qx 'dashboard.sqlite'
  zstd -dc "$DATA/backups/$(archives)" | tar -tf - | grep -qx 'blobs/mod/abc'
}

@test "archive does not contain secret.key" {
  run_backup
  [ "$status" -eq 0 ]
  names="$(zstd -dc "$DATA/backups/$(archives)" | tar -tf -)"
  ! grep -q 'secret.key' <<<"$names"
  # and not in the bytes either
  zstd -dc "$DATA/backups/$(archives)" | tar -xf - -O blobs/mod/abc | grep -q blob-original
}

@test "other files in backups are never touched" {
  echo keep >"$DATA/backups/pre-1.0.0-abc-20261001T000000Z.sqlite"
  echo keep >"$DATA/backups/pre-1.0.0-abc-20261001T000000Z.rev"
  run_backup
  [ "$status" -eq 0 ]
  [ "$(cat "$DATA/backups/pre-1.0.0-abc-20261001T000000Z.sqlite")" = keep ]
  [ "$(cat "$DATA/backups/pre-1.0.0-abc-20261001T000000Z.rev")" = keep ]
}

@test "a failed run deletes nothing and notifies the admins" {
  old="$DATA/backups/dash-20200101T000000Z.tar.zst"
  echo old >"$old"
  rm "$DATA/dashboard.sqlite"
  run_backup
  [ "$status" -ne 0 ]
  [ -f "$old" ]
  ! grep -q '^cli prune' "$CALLS"
  grep -q '^notify Backup failed' "$STATE/notices"
}

@test "a target without an age recipient is an error and nothing is copied" {
  printf 'BACKUP_TARGET=path\nBACKUP_MOUNT_PATH=%s\n' "$STATE/nas" >"$CONF/backup.env"
  run_backup
  [ "$status" -ne 0 ]
  [[ "$output" == *"BACKUP_AGE_RECIPIENT"* ]]
  [ -z "$(ls -A "$STATE/nas")" ]
}

@test "rsync target: encrypted copy leaves the box, unencrypted never" {
  cat >"$CONF/backup.env" <<EOF
BACKUP_TARGET=rsync
BACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
BACKUP_RSYNC_DEST=nasuser@nas.example:backups/
BACKUP_SSH_KEY=/etc/dashboard/backup_key
BACKUP_KNOWN_HOSTS=/etc/dashboard/backup_known_hosts
EOF
  run_backup
  echo "$output"
  [ "$status" -eq 0 ]
  [ -f "$STATE/nas/$(archives).age" ]
  [ ! -e "$STATE/nas/$(archives)" ]
  grep -q 'BatchMode=yes' "$CALLS"
  grep -q 'StrictHostKeyChecking=yes' "$CALLS"
}

@test "off-box failure keeps the local backup, exits non-zero and notifies" {
  cat >"$CONF/backup.env" <<EOF
BACKUP_TARGET=rsync
BACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
BACKUP_RSYNC_DEST=nasuser@nas.example:backups/
BACKUP_SSH_KEY=/etc/dashboard/backup_key
BACKUP_KNOWN_HOSTS=/etc/dashboard/backup_known_hosts
EOF
  STUB_RSYNC_FAIL=1 run_backup
  [ "$status" -ne 0 ]
  [ "$(archives | wc -l)" -eq 1 ]
  grep -q 'off-box copy' "$STATE/notices"
  # the verified local archive still gets retention; the remote side is never pruned after a failed copy
  grep -q '^cli prune' "$CALLS"
  ! grep -q '^cli prune-remote' "$CALLS"
  ! grep -q -- '--delete' "$CALLS"
}

@test "mounted-path target refuses a path that is not a mount point" {
  mkdir "$STATE/mnt"
  printf 'BACKUP_TARGET=path\nBACKUP_MOUNT_PATH=%s\nBACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqq\n' "$STATE/mnt" >"$CONF/backup.env"
  STUB_NOT_MOUNTED=1 run_backup
  [ "$status" -ne 0 ]
  [ -z "$(ls -A "$STATE/mnt")" ]
  [ "$(archives | wc -l)" -eq 1 ]
}

@test "mounted-path target gets the encrypted copy" {
  mkdir "$STATE/mnt"
  printf 'BACKUP_TARGET=path\nBACKUP_MOUNT_PATH=%s\nBACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqq\n' "$STATE/mnt" >"$CONF/backup.env"
  run_backup
  echo "$output"
  [ "$status" -eq 0 ]
  [ -f "$STATE/mnt/$(archives).age" ]
}

@test "restore round-trips a database and keeps pre-restore copy" {
  run_backup
  [ "$status" -eq 0 ]
  arc="$DATA/backups/$(archives)"
  # the state changes after the backup
  sqlite3 "$DATA/dashboard.sqlite" "UPDATE t SET v='changed'"
  echo "blob-changed" >"$DATA/blobs/mod/abc"
  run_restore "$arc"
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(sqlite3 "$DATA/dashboard.sqlite" 'SELECT v FROM t')" = original ]
  [ "$(cat "$DATA/blobs/mod/abc")" = blob-original ]
  pre="$(ls -d "$DATA"/pre-restore-*)"
  [ "$(sqlite3 "$pre/dashboard.sqlite" 'SELECT v FROM t')" = changed ]
  [ "$(cat "$pre/blobs/mod/abc")" = blob-changed ]
  [ "$(stat -c %a "$DATA/dashboard.sqlite")" = 640 ]
  grep -q '^systemctl stop dashboard.service' "$CALLS"
  grep -q '^systemctl start dashboard.service' "$CALLS"
  # the secret key was not touched
  [ -f "$DATA/config/secret.key" ]
}

@test "restore decrypts an .age archive with the identity file" {
  run_backup
  arc="$DATA/backups/$(archives)"
  cp "$arc" "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst.age"
  echo AGE-SECRET-KEY-1TEST >"$BATS_TEST_TMPDIR/id.txt"
  sqlite3 "$DATA/dashboard.sqlite" "UPDATE t SET v='changed'"
  run_restore --identity "$BATS_TEST_TMPDIR/id.txt" "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst.age"
  echo "$output"
  [ "$status" -eq 0 ]
  grep -q '^age -d' "$CALLS"
  [ "$(sqlite3 "$DATA/dashboard.sqlite" 'SELECT v FROM t')" = original ]
}

@test "restore refuses a corrupt archive before touching anything" {
  head -c 2000 /dev/urandom >"$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  run_restore "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  [ "$status" -ne 0 ]
  ! grep -q '^systemctl stop' "$CALLS"
  [ "$(sqlite3 "$DATA/dashboard.sqlite" 'SELECT v FROM t')" = original ]
  [ -z "$(ls -d "$DATA"/pre-restore-* 2>/dev/null || true)" ]
}

@test "restore refuses archives with .. paths, absolute paths and links" {
  w="$BATS_TEST_TMPDIR/evil"
  mkdir -p "$w/in"
  cp "$DATA/dashboard.sqlite" "$w/in/dashboard.sqlite"
  ln -s /etc/passwd "$w/in/link"
  tar -C "$w/in" -cf - dashboard.sqlite link | zstd -q -o "$w/links.tar.zst"
  tar -C "$w/in" --transform 's,^dashboard.sqlite,../dashboard.sqlite,' -cf - dashboard.sqlite | zstd -q -o "$w/dots.tar.zst"
  tar -P -C "$w/in" --transform "s,^dashboard.sqlite,$w/abs.sqlite," -cf - dashboard.sqlite | zstd -q -o "$w/abs.tar.zst"
  for f in links dots abs; do
    run_restore "$w/$f.tar.zst"
    echo "$f: $output"
    [ "$status" -ne 0 ]
  done
  ! grep -q '^systemctl stop' "$CALLS"
  [ ! -e "$w/abs.sqlite" ]
}

@test "restore refuses a database that fails its integrity check" {
  w="$BATS_TEST_TMPDIR/bad"
  mkdir -p "$w"
  printf 'SQLite format 3\0' >"$w/dashboard.sqlite"
  head -c 8192 /dev/zero | tr '\0' 'x' >>"$w/dashboard.sqlite"
  tar -C "$w" -cf - dashboard.sqlite | zstd -q -o "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  run_restore "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  [ "$status" -ne 0 ]
  ! grep -q '^systemctl stop' "$CALLS"
  [ "$(sqlite3 "$DATA/dashboard.sqlite" 'SELECT v FROM t')" = original ]
}

@test "restore prints the way back when the health check fails" {
  run_backup
  arc="$DATA/backups/$(archives)"
  STUB_HEALTH_FAIL=1 run_restore "$arc"
  [ "$status" -ne 0 ]
  [[ "$output" == *"To go back"* ]]
  [[ "$output" == *"pre-restore-"* ]]
  ls -d "$DATA"/pre-restore-*
}

@test "dry run changes nothing" {
  DASH_DRY_RUN=1 run_backup
  [ "$status" -eq 0 ]
  [ -z "$(archives)" ]
  DASH_DRY_RUN=1 run_restore "$DATA/dashboard.sqlite"
  [ "$status" -eq 0 ]
  [ -z "$(ls -d "$DATA"/pre-restore-* 2>/dev/null || true)" ]
}

@test "units have the required directives" {
  s="$DEPLOY_SRC/systemd/dashboard-backup.service"
  t="$DEPLOY_SRC/systemd/dashboard-backup.timer"
  for d in Type=oneshot User=dashboard ExecStart=/opt/dashboard/deploy/backup/backup.sh ProtectSystem=strict \
    ReadWritePaths=/var/lib/dashboard NoNewPrivileges=yes EnvironmentFile=/etc/dashboard/env 'CapabilityBoundingSet=' \
    'SystemCallFilter=@system-service' ReadOnlyPaths=/etc/dashboard; do
    grep -qxF -- "$d" "$s" || { echo "missing in service: $d"; return 1; }
  done
  for d in 'OnCalendar=*-*-* 03:30:00' RandomizedDelaySec=15min Persistent=true WantedBy=timers.target; do
    grep -qxF -- "$d" "$t" || { echo "missing in timer: $d"; return 1; }
  done
}

install_backup_units() {
  DASH_ROOT="$ROOT" PATH="$BIN:$PATH" CALLS="$CALLS" STATE="$STATE" DEPLOY_DIR="$DEPLOY_SRC" run bash -c '
    set -euo pipefail
    . "$DEPLOY_DIR/lib/common.sh"
    . "$DEPLOY_DIR/lib/nightly-backup.sh"
    SYSTEMD_DIR_ABS=/etc/systemd/system
    install_file() { local d="$2"; mkdir -p "$(dirname "$d")"; FILE_CHANGED=0; if ! cmp -s "$1" "$d"; then cp "$1" "$d"; FILE_CHANGED=1; CHANGED=1; echo "wrote $d"; fi; }
    install_nightly_backup
  '
}

@test "install_nightly_backup installs the units, enables the timer and a second run changes nothing" {
  stub_plain systemctl 'case "$1" in is-enabled) [ -e "$STATE/enabled" ] ;; enable) touch "$STATE/enabled" ;; esac'
  install_backup_units
  echo "$output"
  [ "$status" -eq 0 ]
  [ -f "$ROOT/etc/systemd/system/dashboard-backup.service" ]
  [ -f "$ROOT/etc/systemd/system/dashboard-backup.timer" ]
  grep -q '^systemctl enable --now dashboard-backup.timer' "$CALLS"
  : >"$CALLS"
  install_backup_units
  [ "$status" -eq 0 ]
  [[ "$output" != *wrote* ]]
  ! grep -q 'daemon-reload\|^systemctl enable' "$CALLS"
}

@test "install_nightly_backup writes a drop-in for a mounted-path target and removes it again" {
  stub_plain systemctl 'case "$1" in is-enabled) [ -e "$STATE/enabled" ] ;; enable) touch "$STATE/enabled" ;; esac'
  mkdir -p "$ROOT/mnt/nas"
  printf 'BACKUP_TARGET=path\nBACKUP_MOUNT_PATH=/mnt/nas\nBACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqq\n' >"$CONF/backup.env"
  install_backup_units
  [ "$status" -eq 0 ]
  grep -qx 'ReadWritePaths=/mnt/nas' "$ROOT/etc/systemd/system/dashboard-backup.service.d/mount.conf"
  : >"$CONF/backup.env"
  install_backup_units
  [ "$status" -eq 0 ]
  [ ! -e "$ROOT/etc/systemd/system/dashboard-backup.service.d/mount.conf" ]
}
