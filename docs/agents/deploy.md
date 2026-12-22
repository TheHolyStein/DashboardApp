# Deploy kit and ops

Debian install kit (install, systemd, Caddy, backup, launcher, bats). Ops prose lives in `docs/ops/` (below, not repeated). Root scripts, CI, lint, e2e: `tooling.md`.

## Files

Paths relative to repo root.

| Path | Role |
|---|---|
| `config/launcher.example.yaml` | Example `/etc/dashboard/launcher.yaml` (`apps: []`, commented entry) |
| `deploy/install.sh` | Ordered idempotent root installer; sources `lib/*.sh` |
| `deploy/lib/*.sh` | `checks packages node users-dirs secret build backup migrate services launcher nightly-backup health admin` + `common` (wrappers, `DASH_DRY_RUN`, `rp`) + `net` |
| `deploy/doctor.sh` | Read-only health check; runs `apps/server/dist/cli.js doctor` as `dashboard` (logic in `apps/server/src/core/doctor.ts`) |
| `deploy/ufw.sh` | Firewall: `--dry-run --yes --force --lan <cidr>`; refuses to cut off SSH |
| `deploy/ssh/60-dashboard.conf` | sshd drop-in: no passwords, no root |
| `deploy/tailscale-acl.example.jsonc` | Example ACL |
| `deploy/systemd/*` | `dashboard.service`, `dashboard-backup.{service,timer}`, `dashboard-netscan.{socket,service}`, `caddy-dashboard.conf` |
| `deploy/caddy/Caddyfile.tmpl` | Rendered to `/etc/caddy/Caddyfile` |
| `deploy/backup/` | `backup.sh`, `restore.sh`, `env.sh`, `backup.env.example` |
| `deploy/launcher/` | `gen-units.sh`, `dashboard-app@.service.tmpl`, `caddy-apps.tmpl`, `90-dashboard-launcher.rules` (polkit) |
| `deploy/test/` | bats: `install`, `install-update`, `units`, `caddy`, `launcher`, `backup`; `helpers.bash`; `Dockerfile` |
| `docs/ops/` | Owner guides (below) |

## Interfaces

### Env vars (deploy and tooling)
`DASH_DATA_DIR`, `DASH_CONFIG_DIR`, `DASH_PORT` (default 8787), `DASH_SECRET_KEY_FILE`, `DASH_PASSWORD` (CLI user:create), `DASH_ROOT` (deploy path prefix, test seam), `DASH_DRY_RUN=1` (print mutating commands), `DASH_TS_HOSTNAME`/`DASH_TS_ADDR` (override Tailscale detection), `DASH_HEALTH_TIMEOUT` (s, default 30), `DASH_ENV_FILE` (doctor), `DASH_BACKUP_ENV`, `DASH_BACKUP_CLI`, `DASH_BACKUP_OFFBOX_TIMEOUT` (default 3600), `NODE_OPTIONS=--max-old-space-size=1536` set for the build in `lib/build.sh`.

### Deploy layout
- Code `/opt/dashboard` (root-owned), data `/var/lib/dashboard`, config `/etc/dashboard` (`env`, `secret.key`, `launcher.yaml`, `backup.env`). User `dashboard`, no login.
- `dashboard.service`: `ExecStart=/usr/bin/node apps/server/dist/main.js`, `EnvironmentFile=/etc/dashboard/env`, `MemoryHigh=300M`/`MemoryMax=400M`, strict sandbox (`ProtectSystem=strict`, `ReadWritePaths=/var/lib/dashboard`, no MemoryDenyWriteExecute, no IPAddressDeny).
- `dashboard-backup.timer`: 03:30 + up to 15 min random, `Persistent=true`.
- Caddy (`Caddyfile.tmpl`, only `${TS_HOSTNAME} ${TS_BIND_ADDR} ${DASH_PORT} ${APPS_PORT}` substituted): `admin off` (use `systemctl restart caddy`), TLS via `get_certificate tailscale`, binds Tailscale address only, `X-Forwarded-For {remote_host}` set once, `/api/stream` unbuffered (`flush_interval -1`, excluded from compression), `request_body max_size 25MB`, `/.well-known/caldav` -> `/dav/`, second site `${TS_HOSTNAME}:${APPS_PORT}` (default 8443, env `DASH_APPS_PORT`) is the launcher apps origin and alone imports `/etc/caddy/dashboard-apps/*.caddy` (forward_auth + `dash_sid` stripping, nosniff, Referrer-Policy); the dashboard site 307-redirects `/apps/*` there and adds `frame-src` for it; `ufw.sh` opens the apps port on tailscale0 only, one `handle_errors` block per site (502 text).
- Launcher (`config/launcher.example.yaml`): per app `id name icon workdir start stop port health startTimeoutSec user memoryMax cpuQuota minimalMode stripPrefix allowedUsers`. `install.sh` validates via `node apps/server/dist/cli.js launcher:render` before any unit/Caddy/firewall change, then `deploy/launcher/gen-units.sh` writes units, start scripts, Caddy snippets, polkit rule `/etc/polkit-1/rules.d/90-dashboard-launcher.rules`.
- Backup: archive `backups/dash-<UTC>.tar.zst` (DB + blobs, never `secret.key`); with `BACKUP_TARGET` (`rsync` | `path`) also age-encrypted (`BACKUP_AGE_RECIPIENT`, `BACKUP_RSYNC_DEST`, `BACKUP_SSH_KEY`, `BACKUP_KNOWN_HOSTS`, `BACKUP_MOUNT_PATH` + marker `.dashboard-backup-target`). Failure notifies admins via `dash_cli notify`. `restore.sh [--identity <age id>] <archive>`: root, stages in the parent of the data dir, moves old data to `dashboard-pre-restore-<stamp>/`, never deletes.


## Flow

### `install.sh` (idempotent; flags `--no-firewall --allow-audit --yes --rebuild`)
1. checks (root, Debian >=12, amd64/arm64, >=2 GB disk, >=1 GB RAM, Tailscale up) -> 2. apt packages + unattended-upgrades -> 3. Node 24 (NodeSource, pinned key) + corepack -> 4. user/dirs -> 5. `secret.key` and `env` (written once, never overwritten; modes fixed to `root:dashboard 0640`) -> 6. `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm rebuild better-sqlite3 @node-rs/argon2 sharp`, `pnpm audit --prod --audit-level high` -> 7. `pnpm build` -> 8. DB backup `pre-<version>-<prev rev>-<ts>.{sqlite,rev}` (renamed `*.done.*` after success; rollback block printed on failure) -> 9. migrations happen on server start -> 10. validate launcher, units, backup timer, Caddyfile render+validate, tailscale certs, SSH drop-in, `ufw.sh` -> 11. restart changed units, wait for `http://127.0.0.1:8787/api/health` -> 12. prompt first admin if none -> 13. summary.
Steps 6-9 skipped when checkout equals deployed revision and the build outputs exist (unless `--rebuild`). Full detail: `deploy/README.md`.

### Update
`git pull` in `/opt/dashboard`, run `install.sh` (see `docs/ops/update-and-rollback.md`).

## Invariants / gotchas

- Caddy `admin off`: reload does not work, restart. Only one `handle_errors` block per site (Caddy 2.6 on Debian 13).
- Server binds 127.0.0.1; Caddy is the only listener on the Tailscale address. Do not widen.
- Deploy scripts honour `DASH_ROOT` and `DASH_DRY_RUN`; new mutating commands must go through the `common.sh` wrappers or tests (fake root) will touch the real system.
- `secret.key` is never in backups, snapshots or logs.
- Locally without a container only `bash -n deploy/install.sh deploy/ufw.sh deploy/lib/*.sh` and `deploy/ufw.sh --dry-run --lan 192.168.1.0/24` are safe.
- Items verifiable only on the device (systemd-analyze score <= 2.5, real certs, restore drill) are listed in `deploy/README.md`.

## Tests

| Where | What | Run |
|---|---|---|
| `deploy/test/*.bats` | Fake-root tests with stubbed externals (`stub`, `make_env` in `helpers.bash`); `install`, `install-update`, `units`, `caddy`, `launcher`, `backup` (largest, 619 lines) | `docker build -f deploy/test/Dockerfile -t dashboard-deploy-test . && docker run --rm dashboard-deploy-test` (debian stable-slim; runs as root) |

- Test files must live in `deploy/test` (`helpers.bash` refuses otherwise; `make_env` copies the deploy dir).

## Extend here

- Installer step: add `deploy/lib/<concern>.sh` (source only, `# shellcheck shell=bash`), call from `deploy/install.sh` in order, add a case to `deploy/test/install*.bats` using `stub`; update `deploy/README.md`.
- New systemd unit: add to `deploy/systemd/`, install in `lib/services.sh`, assert in `deploy/test/units.bats`.
- Caddy change: edit `deploy/caddy/Caddyfile.tmpl` (only the four vars in `RENDER_VARS` of `deploy/lib/services.sh` are substituted), assert in `deploy/test/caddy.bats`.
- Launcher field: server schema in `apps/server/src/core/launcher/`, `config/launcher.example.yaml`, `deploy/launcher/gen-units.sh` + templates, `deploy/test/launcher.bats`, `docs/ops/launcher.md`.
- Backup change: `deploy/backup/{backup,restore,env}.sh`, `deploy/test/backup.bats`, `docs/ops/backup-restore.md`.

## Ops docs (`docs/ops/`)

| File | Covers |
|---|---|
| `setup-guide.md` | Futro to running dashboard: Debian, SSH keys, Tailscale+ACL, installer, first sign-in, phone app |
| `update-and-rollback.md` | 3-command update, pre-update backups, rollback after failed or bad update |
| `backup-restore.md` | Nightly backup, age + NAS target (rsync/path), restore, restore drill |
| `launcher.md` | launcher.yaml apps, same-origin security warning, requirements, troubleshooting |
| `second-person.md` | Tailscale access, user creation, module grants, 2FA, app passwords |
| `calendar-sync.md` | CalDAV clients (Apple, DAVx5, Thunderbird), URL layout, troubleshooting |
| `troubleshooting.md` | doctor checks, disk space, DB-only restore, lost secret.key, lockout |
