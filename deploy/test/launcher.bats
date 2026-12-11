#!/usr/bin/env bats
# Launcher unit generation (deploy/launcher/gen-units.sh). Runs in a fake root (DASH_ROOT) with stubbed useradd,
# getent and systemctl; nothing real is touched. Tests that check generated content need the real renderer
# (apps/server/dist/cli.js, or the TypeScript sources with node) and skip without it; the container has no node.

DEPLOY="$(cd "$BATS_TEST_DIRNAME/.." && pwd -P)"
REPO="$(dirname "$DEPLOY")"

stub() {
  local name="$1" body="$2"
  {
    echo '#!/bin/sh'
    echo "echo \"$name \$*\" >>\"$CALLS\""
    echo "$body"
  } >"$BIN/$name"
  chmod +x "$BIN/$name"
}

setup() {
  ROOT="$BATS_TEST_TMPDIR/root"
  BIN="$BATS_TEST_TMPDIR/bin"
  CALLS="$BATS_TEST_TMPDIR/calls.log"
  USERS="$BATS_TEST_TMPDIR/users"
  mkdir -p "$ROOT/etc/dashboard" "$ROOT/etc/caddy/dashboard-apps" "$ROOT/etc/systemd/system" "$ROOT/etc/polkit-1/rules.d" "$BIN"
  : >"$CALLS"
  : >"$USERS"
  # getent passwd <user> reads "name:x:uid:gid:comment" lines from $USERS
  stub getent "[ \"\$1\" = passwd ] && grep \"^\$2:\" \"$USERS\""
  stub useradd 'exit 0'
  stub systemctl 'exit 0'
  YAML="$ROOT/etc/dashboard/launcher.yaml"
  RENDER=""
}

# need_renderer: sets RENDER to a command line that renders for real, or skips the test.
need_renderer() {
  if [ -f "$REPO/apps/server/src/auth/register-ts.ts" ] && command -v node >/dev/null 2>&1; then
    printf '#!/bin/sh\nexec node --experimental-transform-types --import "%s" "%s" launcher:render "$@"\n' \
      "$REPO/apps/server/src/auth/register-ts.ts" "$REPO/apps/server/src/auth/cli.ts" >"$BIN/render"
    chmod +x "$BIN/render"
    RENDER="$BIN/render"
  elif [ -f "$REPO/apps/server/dist/cli.js" ] && command -v node >/dev/null 2>&1; then
    printf '#!/bin/sh\nexec node "%s" launcher:render "$@"\n' "$REPO/apps/server/dist/cli.js" >"$BIN/render"
    chmod +x "$BIN/render"
    RENDER="$BIN/render"
  else
    skip "no renderer available (needs node and the built or source server)"
  fi
}

app_yaml() { # id port [extra lines]
  cat <<EOF
apps:
  - id: $1
    name: App $1
    workdir: /opt/$1-app
    start: npm run start
    port: $2
    user: $1
    memoryMax: 1G
    cpuQuota: 150%
EOF
}

gen() {
  DASH_ROOT="$ROOT" PATH="$BIN:$PATH" DASH_LAUNCHER_RENDER="$RENDER" \
    run bash "$DEPLOY/launcher/gen-units.sh"
}

UNIT_DIR() { echo "$ROOT/etc/systemd/system"; }

# A renderer stand-in for the tests that only care about the apply and removal steps: one app "fake".
fake_render() {
  cat >"$BIN/fake-render" <<'EOS'
#!/bin/sh
out="$2"
mkdir -p "$out/units" "$out/scripts" "$out/caddy" "$out/polkit"
printf 'fake\tfake\t/opt/fake\n' >"$out/apps.tsv"
printf '# Managed by dashboard install.sh\nunit\n' >"$out/units/dashboard-app-fake.service"
printf '#!/bin/sh\nrun\n' >"$out/scripts/fake.start.sh"
printf '# Managed by dashboard install.sh\nsnippet\n' >"$out/caddy/fake.caddy"
printf '// Managed by dashboard install.sh\n"dashboard-app-fake.service"\n' >"$out/polkit/90-dashboard-launcher.rules"
EOS
  chmod +x "$BIN/fake-render"
  RENDER="$BIN/fake-render"
}

@test "valid yaml generates unit with expected ExecStart, User, MemoryMax" {
  need_renderer
  app_yaml skills 3000 >"$YAML"
  gen
  echo "$output"
  [ "$status" -eq 0 ]
  u="$(UNIT_DIR)/dashboard-app-skills.service"
  grep -qxF 'ExecStart=/bin/sh /usr/local/lib/dashboard-launcher/skills.start.sh' "$u"
  grep -qxF 'User=skills' "$u"
  grep -qxF 'MemoryMax=1G' "$u"
  grep -qxF 'NoNewPrivileges=yes' "$u"
  grep -qxF 'Restart=no' "$u"
  grep -qxF 'npm run start' "$ROOT/usr/local/lib/dashboard-launcher/skills.start.sh"
  grep -q 'reverse_proxy 127.0.0.1:3000' "$ROOT/etc/caddy/dashboard-apps/skills.caddy"
  grep -q '^useradd .*--shell /usr/sbin/nologin .*skills$' "$CALLS"
  grep -q '^systemctl daemon-reload' "$CALLS"
}

@test "id with slash rejected" {
  need_renderer
  app_yaml 'a/b' 3000 >"$YAML"
  gen
  [ "$status" -ne 0 ]
  [[ "$output" == *"invalid"* ]]
  [ -z "$(ls "$(UNIT_DIR)")" ]
  [ -z "$(ls "$ROOT/etc/caddy/dashboard-apps")" ]
  ! grep -q '^useradd' "$CALLS"
}

@test "port < 1024 rejected" {
  need_renderer
  app_yaml skills 80 >"$YAML"
  gen
  [ "$status" -ne 0 ]
  [[ "$output" == *"port"* ]]
  [ -z "$(ls "$(UNIT_DIR)")" ]
}

@test "polkit rule names only the generated units" {
  need_renderer
  { app_yaml skills 3000; app_yaml tools 3001 | tail -n +2; } >"$YAML"
  gen
  [ "$status" -eq 0 ]
  r="$ROOT/etc/polkit-1/rules.d/90-dashboard-launcher.rules"
  grep -qF '["dashboard-app-skills.service","dashboard-app-tools.service"]' "$r"
  [ "$(grep -o 'dashboard-app-[a-z0-9-]*\.service' "$r" | sort -u | wc -l)" -eq 2 ]
  grep -qF 'subject.user !== "dashboard"' "$r"
  grep -qF '"start"' "$r"
  grep -qF '"stop"' "$r"
  ! grep -qE 'restart|enable|disable|daemon-reload' "$r"
}

@test "re-run with removed app deletes its unit and snippet" {
  need_renderer
  { app_yaml skills 3000; app_yaml tools 3001 | tail -n +2; } >"$YAML"
  gen
  [ "$status" -eq 0 ]
  [ -f "$(UNIT_DIR)/dashboard-app-tools.service" ]
  [ -f "$ROOT/etc/caddy/dashboard-apps/tools.caddy" ]
  app_yaml skills 3000 >"$YAML"
  : >"$CALLS"
  gen
  [ "$status" -eq 0 ]
  [ ! -e "$(UNIT_DIR)/dashboard-app-tools.service" ]
  [ ! -e "$ROOT/etc/caddy/dashboard-apps/tools.caddy" ]
  [ ! -e "$ROOT/usr/local/lib/dashboard-launcher/tools.start.sh" ]
  [ -f "$(UNIT_DIR)/dashboard-app-skills.service" ]
  grep -q '^systemctl stop dashboard-app-tools.service' "$CALLS"
  ! grep -qF 'dashboard-app-tools' "$ROOT/etc/polkit-1/rules.d/90-dashboard-launcher.rules"
}

@test "removing every app removes the polkit rule; no yaml at all succeeds" {
  fake_render
  : >"$YAML"
  echo 'apps: []' >"$YAML"
  gen
  # the fake renderer ignores the file and always renders one app
  [ "$status" -eq 0 ]
  [ -f "$ROOT/etc/polkit-1/rules.d/90-dashboard-launcher.rules" ]
  rm "$YAML"
  gen
  [ "$status" -eq 0 ]
  [ ! -e "$ROOT/etc/polkit-1/rules.d/90-dashboard-launcher.rules" ]
  [ ! -e "$(UNIT_DIR)/dashboard-app-fake.service" ]
  [ ! -e "$ROOT/etc/caddy/dashboard-apps/fake.caddy" ]
}

@test "a second run changes nothing" {
  fake_render
  echo 'apps: []' >"$YAML"
  gen
  [ "$status" -eq 0 ]
  : >"$CALLS"
  gen
  [ "$status" -eq 0 ]
  [[ "$output" != *"install "* ]]
  ! grep -q 'daemon-reload' "$CALLS"
}

@test "an existing login user is refused before anything changes" {
  fake_render
  echo 'apps: []' >"$YAML"
  echo 'fake:x:1000:1000:Some Person:/home/fake:/bin/bash' >"$USERS"
  gen
  [ "$status" -ne 0 ]
  [[ "$output" == *"existing login user"* ]]
  [ -z "$(ls "$(UNIT_DIR)")" ]
}

@test "an existing system user not created for an app is refused" {
  fake_render
  echo 'apps: []' >"$YAML"
  echo 'fake:x:105:105:PostgreSQL:/var/lib/postgresql:/bin/bash' >"$USERS"
  gen
  [ "$status" -ne 0 ]
  [ -z "$(ls "$(UNIT_DIR)")" ]
}

@test "a user created for an app earlier is reused" {
  fake_render
  echo 'apps: []' >"$YAML"
  echo 'fake:x:990:990:Dashboard launcher app:/opt/fake:/usr/sbin/nologin' >"$USERS"
  gen
  [ "$status" -eq 0 ]
  ! grep -q '^useradd' "$CALLS"
}

@test "dry run prints the commands and writes nothing" {
  fake_render
  echo 'apps: []' >"$YAML"
  DASH_DRY_RUN=1 DASH_ROOT="$ROOT" PATH="$BIN:$PATH" DASH_LAUNCHER_RENDER="$RENDER" run bash "$DEPLOY/launcher/gen-units.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"+ useradd"* ]]
  [ -z "$(ls "$(UNIT_DIR)")" ]
}

# Source gen-units.sh the way install.sh does and report the flags it sets.
# COMMIT=1 (default) means the dashboard restart of install.sh step 11 succeeded.
gen_flags() {
  DASH_ROOT="$ROOT" PATH="$BIN:$PATH" DASH_LAUNCHER_RENDER="$RENDER" DEPLOY="$DEPLOY" COMMIT="${COMMIT:-1}" \
    run bash -c '. "$DEPLOY/lib/common.sh"; APP_DIR=/nonexistent; CADDY_CHANGED=0; UNITS_CHANGED=0; make_tmp
      . "$DEPLOY/launcher/gen-units.sh"; gen_launcher_units; echo "FLAGS units=$UNITS_CHANGED caddy=$CADDY_CHANGED"
      if [ "$COMMIT" = 1 ]; then launcher_commit_applied; fi; cleanup_tmp'
}

@test "a change to launcher.yaml alone makes install restart the dashboard" {
  fake_render
  echo 'apps: []' >"$YAML"
  gen_flags
  [ "$status" -eq 0 ]
  [[ "$output" == *"FLAGS units=1"* ]]
  gen_flags
  [[ "$output" == *"FLAGS units=0"* ]]
  echo '# allowedUsers changed' >>"$YAML"
  gen_flags
  [[ "$output" == *"FLAGS units=1"* ]]
  gen_flags
  [[ "$output" == *"FLAGS units=0"* ]]
  rm "$YAML"
  gen_flags
  [[ "$output" == *"FLAGS units=1"* ]]
  gen_flags
  [[ "$output" == *"FLAGS units=0"* ]]
}

@test "no launcher.yaml and nothing installed does not restart the dashboard" {
  fake_render
  gen_flags
  [ "$status" -eq 0 ]
  [[ "$output" == *"FLAGS units=0"* ]]
}

@test "a user name whose group already exists is refused" {
  fake_render
  echo 'apps: []' >"$YAML"
  stub getent 'case "$1" in group) [ "$2" = fake ] && echo "fake:x:500:" ;; passwd) exit 2 ;; esac'
  gen
  [ "$status" -ne 0 ]
  [[ "$output" == *"group"* ]]
  [ -z "$(ls "$(UNIT_DIR)")" ]
}

@test "an install that dies after the launcher step retries the restart on the next run" {
  fake_render
  echo 'apps: []' >"$YAML"
  COMMIT=0 gen_flags
  [[ "$output" == *"FLAGS units=1"* ]]
  COMMIT=0 gen_flags # step 11 never happened
  [[ "$output" == *"FLAGS units=1"* ]]
  COMMIT=1 gen_flags # the restart succeeded this time
  [[ "$output" == *"FLAGS units=1"* ]]
  gen_flags
  [[ "$output" == *"FLAGS units=0"* ]]
  # revocation: the file changes, the install dies, the next run still restarts
  echo '# user removed from allowedUsers' >>"$YAML"
  COMMIT=0 gen_flags
  COMMIT=0 gen_flags
  [[ "$output" == *"FLAGS units=1"* ]]
}

@test "standalone gen-units.sh restarts dashboard.service when the config changed, once" {
  fake_render
  echo 'apps: []' >"$YAML"
  gen
  [ "$status" -eq 0 ]
  grep -q '^systemctl restart dashboard.service' "$CALLS"
  : >"$CALLS"
  gen
  ! grep -q 'restart dashboard.service' "$CALLS"
  echo '# changed' >>"$YAML"
  gen
  grep -q '^systemctl restart dashboard.service' "$CALLS"
}

@test "the Caddyfile has one handle_errors per site; the app message lives only on the apps origin" {
  f="$DEPLOY/caddy/Caddyfile.tmpl"
  [ "$(grep -cE '^[[:space:]]*handle_errors \{' "$f")" -eq 2 ]
  apps_site="$(grep -n '^\${TS_HOSTNAME}:\${APPS_PORT} {' "$f" | cut -d: -f1)"
  app="$(grep -n 'App unavailable' "$f" | head -1 | cut -d: -f1)"
  dash="$(grep -n 'Dashboard unavailable' "$f" | head -1 | cut -d: -f1)"
  [ -n "$apps_site" ] && [ "$dash" -lt "$apps_site" ] && [ "$app" -gt "$apps_site" ]
}
