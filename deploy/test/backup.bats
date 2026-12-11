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
  PARENT="$ROOT/var/lib"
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
  create) [ -z "${STUB_CREATE_SLEEP:-}" ] || exec sleep 30; [ -f "$DASH_DATA_DIR/dashboard.sqlite" ] && sqlite3 "$DASH_DATA_DIR/dashboard.sqlite" ".backup '$2/dashboard.sqlite'" && echo "$2/dashboard.sqlite" ;;
  verify) [ "$(sqlite3 "$2" 'PRAGMA integrity_check' 2>/dev/null)" = ok ] ;;
  prune) ;;
  prune-remote) [ -z "${STUB_PRUNE_REMOTE_FAIL:-}" ] || exit 1; cat >"$STATE/remote-list" ;;
  notify) echo "$*" >>"$STATE/notices" ;;
esac
EOS
  stub_plain age 'out=""; in=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; -r|-i) shift ;; -d) ;; *) in="$1" ;; esac; shift; done
[ -z "${STUB_AGE_FAIL:-}" ] || exit 1
cp "$in" "$out"'
  stub_plain rsync '[ -z "${STUB_RSYNC_SLEEP:-}" ] || exec sleep 30
[ -z "${STUB_RSYNC_FAIL:-}" ] || exit 23
case " $* " in
  *" --list-only "*) ls -1 "$STATE/nas" | sed "s/^/-rw------- 10 2026\/12\/10 03:30:00 /" ;;
  *" --delete "*) for a; do case "$a" in --include=*) rm -f "$STATE/nas/${a#--include=}" ;; esac; done ;;
  *) f=""; for a; do [ -f "$a" ] && f="$a"; done; cp "$f" "$STATE/nas/" ;;
esac'
  stub_plain systemctl 'case "$1" in start) [ -z "${STUB_START_FAIL:-}" ] ;; stop) [ -z "${STUB_STOP_FAIL:-}" ] ;; esac'
  stub_plain sync "exec $(command -v sync) \"\$@\""
  stub_plain chown 'true'
  stub_plain mktemp "exec $(command -v mktemp) \"\$@\""
  stub_plain curl '[ -z "${STUB_HEALTH_FAIL:-}" ]'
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

# A directory on another file system than the data directory (tmpfs); skip where there is none.
shm_dir() {
  SHM="$(mktemp -d /dev/shm/dashbk.XXXXXX 2>/dev/null)" || skip "no /dev/shm"
  [ "$(stat -c %d "$SHM")" != "$(stat -c %d "$DATA")" ] || skip "/dev/shm is on the same device as the test data"
}
teardown() { [ -z "${SHM:-}" ] || rm -rf "$SHM"; }

path_env() {
  printf 'BACKUP_TARGET=path\nBACKUP_MOUNT_PATH=%s\nBACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqq\n' "$1" >"$CONF/backup.env"
}

@test "mounted-path target: a plain directory on the data file system is refused even with the marker" {
  mkdir "$STATE/mnt"
  : >"$STATE/mnt/.dashboard-backup-target"
  path_env "$STATE/mnt"
  run_backup
  [ "$status" -ne 0 ]
  [ ! -e "$STATE/mnt/$(archives).age" ]
  [ "$(archives | wc -l)" -eq 1 ]
}

@test "mounted-path target: a share without the marker file is refused" {
  shm_dir
  path_env "$SHM"
  run_backup
  [ "$status" -ne 0 ]
  [ -z "$(ls -A "$SHM")" ]
  [[ "$output" == *".dashboard-backup-target"* ]]
}

@test "mounted-path target gets the encrypted copy (other device and marker)" {
  shm_dir
  : >"$SHM/.dashboard-backup-target"
  path_env "$SHM"
  run_backup
  echo "$output"
  [ "$status" -eq 0 ]
  [ -f "$SHM/$(archives).age" ]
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
  pre="$(ls -d "$PARENT"/dashboard-pre-restore-*)"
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
  [ -z "$(ls -d "$PARENT"/dashboard-pre-restore-* 2>/dev/null || true)" ]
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
  ls -d "$PARENT"/dashboard-pre-restore-*
}

@test "dry run changes nothing" {
  DASH_DRY_RUN=1 run_backup
  [ "$status" -eq 0 ]
  [ -z "$(archives)" ]
  DASH_DRY_RUN=1 run_restore "$DATA/dashboard.sqlite"
  [ "$status" -eq 0 ]
  [ -z "$(ls -d "$PARENT"/dashboard-pre-restore-* 2>/dev/null || true)" ]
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
  grep -qx 'ReadWritePaths=-/mnt/nas' "$ROOT/etc/systemd/system/dashboard-backup.service.d/mount.conf"
  : >"$CONF/backup.env"
  install_backup_units
  [ "$status" -eq 0 ]
  [ ! -e "$ROOT/etc/systemd/system/dashboard-backup.service.d/mount.conf" ]
}

# ---- review round 1 ----

# A big archive whose forbidden member comes first: `grep -q` exiting early used to make the check fail open.
big_archive() { # <command run in the staging dir> <out>
  w="$BATS_TEST_TMPDIR/big"
  mkdir -p "$w/in/blobs/m"
  cp "$DATA/dashboard.sqlite" "$w/in/dashboard.sqlite"
  seq 1 30000 | (cd "$w/in/blobs/m" && xargs touch)
  (cd "$w/in" && eval "$1")
  tar --sort=name -C "$w/in" -cf - . | zstd -q -o "$2"
}

@test "restore refuses a link even when it comes first in a large archive" {
  big_archive 'ln -s /etc/passwd 0link' "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  run_restore "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  echo "$output"
  [ "$status" -ne 0 ]
  [[ "$output" == *"links"* ]]
  ! grep -q '^systemctl stop' "$CALLS"
}

@test "restore refuses secret.key even when it comes first in a large archive" {
  big_archive 'echo k >0secret.key; mkdir -p 0d; echo k >0d/secret.key' "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  run_restore "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst"
  [ "$status" -ne 0 ]
  [[ "$output" == *"secret.key"* ]]
  ! grep -q '^systemctl stop' "$CALLS"
}

@test "scripts are executable in the repository" {
  command -v git >/dev/null && git -C "$DEPLOY_SRC" rev-parse --git-dir >/dev/null 2>&1 || skip "not a repository checkout"
  run git -C "$DEPLOY_SRC" ls-files -s -- backup/backup.sh backup/restore.sh
  echo "$output"
  [ "$(grep -c '^100755' <<<"$output")" -eq 2 ]
}

@test "restore: a failure after the stop prints the way back, with sudo, and uses mv not cp" {
  run_backup
  arc="$DATA/backups/$(archives)"
  sqlite3 "$DATA/dashboard.sqlite" "UPDATE t SET v='changed'"
  printf '#!/bin/sh\nexit 1\n' >"$BIN/cp"
  chmod +x "$BIN/cp"
  STUB_START_FAIL=1 run_restore "$arc"
  echo "$output"
  [ "$status" -ne 0 ]
  [[ "$output" == *"To go back"* ]]
  [[ "$output" == *"sudo systemctl stop dashboard.service"* ]]
  [[ "$output" == *"sudo mv "*"pre-restore-"* ]]
  [[ "$output" == *"sudo systemctl start dashboard.service"* ]]
}

@test "restore: sets owner in staging before the stop and creates no lock file" {
  run_backup
  rm -f "$DATA/backups/.lock"
  run_restore "$DATA/backups/$(archives)"
  [ "$status" -eq 0 ]
  [ ! -e "$DATA/backups/.lock" ]
  stop="$(grep -n '^systemctl stop' "$CALLS" | head -1 | cut -d: -f1)"
  own="$(grep -n '^chown .*dashboard.sqlite' "$CALLS" | head -1 | cut -d: -f1)"
  [ "$own" -lt "$stop" ]
}

@test "restore keeps working with a relative archive path" {
  run_backup
  cd "$DATA/backups"
  run_restore "$(archives)"
  echo "$output"
  [ "$status" -eq 0 ]
}

@test "an unreadable backup.env is an error, not 'no target'" {
  printf 'BACKUP_TARGET=path\n' >"$CONF/backup.env"
  chmod 000 "$CONF/backup.env"
  [ ! -r "$CONF/backup.env" ] || { chmod 600 "$CONF/backup.env"; skip "running as root"; }
  run_backup
  chmod 600 "$CONF/backup.env"
  [ "$status" -ne 0 ]
  grep -q '^notify Backup failed' "$STATE/notices"
}

rsync_env() {
  cat >"$CONF/backup.env" <<EOT
BACKUP_TARGET=rsync
BACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
BACKUP_RSYNC_DEST=$1
BACKUP_SSH_KEY=/etc/dashboard/backup_key
BACKUP_KNOWN_HOSTS=/etc/dashboard/backup_known_hosts
EOT
}

@test "a rsync destination without a trailing slash gets one; an empty directory part is refused" {
  rsync_env "nasuser@nas.example:backups"
  run_backup
  [ "$status" -eq 0 ]
  grep -q 'nasuser@nas.example:backups/$' "$CALLS"
  rsync_env "nasuser@nas.example:"
  run_backup
  [ "$status" -ne 0 ]
}

@test "rsync and ssh get timeouts" {
  rsync_env "nasuser@nas.example:backups/"
  run_backup
  [ "$status" -eq 0 ]
  grep -q -- '--timeout=' "$CALLS"
  grep -q 'ConnectTimeout=' "$CALLS"
  grep -q 'ServerAliveInterval=' "$CALLS"
}

@test "a hanging NAS fails the off-box step, still prunes locally, and notifies" {
  rsync_env "nasuser@nas.example:backups/"
  STUB_RSYNC_SLEEP=1 DASH_BACKUP_OFFBOX_TIMEOUT=1 run_backup
  [ "$status" -ne 0 ]
  [ "$(archives | wc -l)" -eq 1 ]
  grep -q '^cli prune' "$CALLS"
  grep -q 'off-box copy' "$STATE/notices"
}

@test "SIGTERM (systemd stop or timeout) ends non-zero and notifies" {
  STUB_CREATE_SLEEP=1 DASH_ROOT="$ROOT" PATH="$BIN:$PATH" DASH_BACKUP_CLI="$BIN/cli" CALLS="$CALLS" STATE="$STATE" \
    setsid bash "$DEPLOY_SRC/backup/backup.sh" >/dev/null 2>&1 &
  pid=$!
  sleep 1
  kill -TERM -- "-$pid"
  wait "$pid" && rc=0 || rc=$?
  [ "$rc" -ne 0 ]
  grep -q '^notify Backup failed' "$STATE/notices"
}

@test "files that vanish while tar reads the blobs do not fail the backup (real tar, exit status 1)" {
  for i in $(seq 1 60); do echo "$i" >"$DATA/blobs/mod/victim-$i"; done
  printf '#!/bin/sh\nrm -f "%s"/blobs/mod/victim-*\n' "$DATA" >"$BATS_TEST_TMPDIR/rmv.sh"
  chmod +x "$BATS_TEST_TMPDIR/rmv.sh"
  TAR_OPTIONS="--checkpoint=1 --checkpoint-action=exec=$BATS_TEST_TMPDIR/rmv.sh" run_backup
  echo "$output"
  [[ "$output" == *"File removed before we read it"* ]]
  [ "$status" -eq 0 ]
  zstd -dc "$DATA/backups/$(archives)" | tar -tf - | grep -qx 'blobs/mod/abc'
}

@test "the archive is synced to disk before it is renamed" {
  run_backup
  [ "$status" -eq 0 ]
  grep -q '^sync .*\.dash-.*\.tar\.zst\.tmp' "$CALLS"
}

@test "a failing remote prune fails the run (not swallowed by process substitution)" {
  rsync_env "nasuser@nas.example:backups/"
  STUB_PRUNE_REMOTE_FAIL=1 run_backup
  [ "$status" -ne 0 ]
  grep -q 'off-box' "$STATE/notices"
}

@test "backup.sh works when started from a directory the service user cannot enter" {
  mkdir "$BATS_TEST_TMPDIR/locked"
  DASH_ROOT="$ROOT" PATH="$BIN:$PATH" DASH_BACKUP_CLI="$BIN/cli" CALLS="$CALLS" STATE="$STATE" \
    run bash -c 'cd "$1" && chmod 000 . && bash "$2"; rc=$?; chmod 755 . 2>/dev/null; exit $rc' _ "$BATS_TEST_TMPDIR/locked" "$DEPLOY_SRC/backup/backup.sh"
  chmod 755 "$BATS_TEST_TMPDIR/locked"
  echo "$output"
  [ "$status" -eq 0 ]
}

@test "install_nightly_backup keeps the existing drop-in and warns when backup.env is invalid" {
  stub_plain systemctl 'case "$1" in is-enabled) [ -e "$STATE/enabled" ] ;; enable) touch "$STATE/enabled" ;; esac'
  mkdir -p "$ROOT/mnt/nas"
  printf 'BACKUP_TARGET=path\nBACKUP_MOUNT_PATH=/mnt/nas\nBACKUP_AGE_RECIPIENT=age1qqqqqqqqqqqqqqqqqqqqqq\n' >"$CONF/backup.env"
  install_backup_units
  [ -f "$ROOT/etc/systemd/system/dashboard-backup.service.d/mount.conf" ]
  printf 'BACKUP_TARGET=bogus\n' >"$CONF/backup.env"
  install_backup_units
  [ "$status" -eq 0 ]
  [[ "$output" == *"WARNING"* ]]
  [ -f "$ROOT/etc/systemd/system/dashboard-backup.service.d/mount.conf" ]
}

# ---- review round 2: root must never follow links planted by the service user ----

victim() {
  VICTIM="$BATS_TEST_TMPDIR/victim"
  echo "precious" >"$VICTIM"
  chmod 644 "$VICTIM"
  VICTIM_DIR="$BATS_TEST_TMPDIR/victim-dir"
  mkdir "$VICTIM_DIR"
}

@test "a symlinked backups/.lock is never followed or changed by restore or backup" {
  victim
  run_backup
  arc="$DATA/backups/$(archives)"
  rm -f "$DATA/backups/.lock"
  ln -s "$VICTIM" "$DATA/backups/.lock"
  run_restore "$arc"
  [ "$status" -eq 0 ]
  run_backup
  [ "$status" -eq 0 ]
  [ "$(cat "$VICTIM")" = precious ]
  [ "$(stat -c %a "$VICTIM")" = 644 ]
  ! grep -q "^chown .*\(\.lock\|$VICTIM\)" "$CALLS"
}

@test "the lock is on the backups directory: a held lock stops both scripts" {
  run_backup
  arc="$DATA/backups/$(archives)"
  flock -n "$DATA/backups" -c 'sleep 4' &
  sleep 1
  rm -f "$STATE/notices"
  run_backup
  [ "$status" -ne 0 ]
  [[ "$output" == *"another backup or restore"* ]]
  # the lock holder may be a restore swapping the database: no notice is written into it
  [ ! -s "$STATE/notices" ]
  run_restore "$arc"
  [ "$status" -ne 0 ]
  [[ "$output" == *"backup is running"* ]]
  wait
}

@test "restore moves planted links aside instead of following them" {
  victim
  run_backup
  arc="$DATA/backups/$(archives)"
  rm -rf "$DATA/dashboard.sqlite" "$DATA/blobs"
  ln -s "$VICTIM" "$DATA/dashboard.sqlite"
  ln -s "$VICTIM_DIR" "$DATA/blobs"
  run_restore "$arc"
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(cat "$VICTIM")" = precious ]
  [ -z "$(ls -A "$VICTIM_DIR")" ]
  [ ! -L "$DATA/dashboard.sqlite" ]
  [ ! -L "$DATA/blobs" ]
  [ "$(sqlite3 "$DATA/dashboard.sqlite" 'SELECT v FROM t')" = original ]
  [ "$(cat "$DATA/blobs/mod/abc")" = blob-original ]
  aside="$(ls -d "$PARENT"/dashboard-pre-restore-*)"
  [ -L "$aside/dashboard.sqlite" ]
  [ -L "$aside/blobs" ]
}

@test "restore stages and keeps the old data under the root-owned parent, not inside the data directory" {
  run_backup
  run_restore "$DATA/backups/$(archives)"
  [ "$status" -eq 0 ]
  grep "^mktemp " "$CALLS" | grep -q -- "-d $PARENT/\.dashboard-restore-stage\."
  [ -d "$(ls -d "$PARENT"/dashboard-pre-restore-*)" ]
  [ -z "$(ls -d "$DATA"/pre-restore-* "$DATA"/.restore-stage.* 2>/dev/null || true)" ]
}

@test "go-back commands match how far the restore got" {
  run_backup
  STUB_STOP_FAIL=1 run_restore "$DATA/backups/$(archives)"
  [ "$status" -ne 0 ]
  [[ "$output" == *"sudo systemctl start dashboard.service"* ]]
  [[ "$output" != *"sudo mv "* ]]
  # failure after everything was moved: the live files are moved away first, then the old ones back
  STUB_START_FAIL=1 run_restore "$DATA/backups/$(archives)"
  [ "$status" -ne 0 ]
  [[ "$output" == *"sudo mv -T '$DATA/dashboard.sqlite' "* ]]
  [[ "$output" == *"dashboard-pre-restore-"* ]]
}

@test "an interactively typed relative identity path is resolved against the caller's directory" {
  command -v script >/dev/null || skip "no script(1)"
  run_backup
  cp "$DATA/backups/$(archives)" "$BATS_TEST_TMPDIR/dash-20261210T033000Z.tar.zst.age"
  echo AGE-SECRET-KEY-1TEST >"$BATS_TEST_TMPDIR/id.txt"
  cd "$BATS_TEST_TMPDIR"
  {
    echo '#!/bin/sh'
    printf 'export DASH_ROOT=%q PATH=%q:"$PATH" DASH_BACKUP_CLI=%q CALLS=%q STATE=%q DASH_HEALTH_TIMEOUT=2\n' "$ROOT" "$BIN" "$BIN/cli" "$CALLS" "$STATE"
    printf 'exec bash %q dash-20261210T033000Z.tar.zst.age\n' "$DEPLOY_SRC/backup/restore.sh"
  } >"$BATS_TEST_TMPDIR/runner.sh"
  chmod +x "$BATS_TEST_TMPDIR/runner.sh"
  run bash -c 'printf "id.txt\n" | script -qec "$1" /dev/null' _ "$BATS_TEST_TMPDIR/runner.sh"
  echo "$output"
  [ "$status" -eq 0 ]
  grep -q "^age -d -i $BATS_TEST_TMPDIR/id.txt" "$CALLS"
}
