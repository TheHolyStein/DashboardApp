# App launcher

The launcher starts and stops separately installed apps (for example the Skills App) from the dashboard, and shows them inside the dashboard under `/apps/<id>/`. Apps are configured over SSH in `/etc/dashboard/launcher.yaml`; nothing about them can be changed from the browser.

## Read this first: an app shares the dashboard's origin

An app is served at `https://<your-host>/apps/<id>/`, which is the same origin as the dashboard. Its JavaScript therefore runs with the rights of whoever opens it: it can call the dashboard's API as that user. The proxy keeps the dashboard's session cookie value and any `Authorization` header away from the app, and renames a `dash_sid` cookie that an app tries to set (also with spaces or tabs around the name, or in other letter case), but that does not stop script running in the page. **Only add apps you trust.**

Access is checked on every request: Caddy asks the dashboard (`/api/launcher/<id>/access`) before proxying. Without a session the answer is 401, for a user who may not use the app 403. Admins may use every app; for everyone else the app's `allowedUsers` list names the handles or names that may (empty means admins only).

## Add the Skills App

1. Copy the example and edit it:

   ```sh
   sudo cp /opt/dashboard/config/launcher.example.yaml /etc/dashboard/launcher.yaml
   sudo chown root:dashboard /etc/dashboard/launcher.yaml
   sudo chmod 0640 /etc/dashboard/launcher.yaml
   sudo nano /etc/dashboard/launcher.yaml
   ```

2. Remove `apps: []`, uncomment the `skills` entry and fill in the two `TODO` lines:

   ```yaml
   apps:
     - id: skills
       name: Skills App
       icon: launch
       workdir: /opt/skills-app     # where the app lives; it may write only here
       start: npm run start         # run by /bin/sh as the app's own user, in workdir, as `exec <start>`: give one command; for several steps put them in a script and name the script here
       stop: ""                     # empty = SIGTERM to the unit
       port: 3000                   # the app must listen on 127.0.0.1:<port>
       health: /                    # polled on 127.0.0.1:<port>; any status below 500 = ready
       startTimeoutSec: 90
       user: skills                 # created for you as a system user
       memoryMax: 1G
       cpuQuota: 150%
       minimalMode: true            # pause non-critical dashboard jobs while the app runs
       stripPrefix: true            # /apps/skills/x is passed on to the app as /x
       allowedUsers: []             # empty = admins only, else handles or names
   ```

3. Put the app in `workdir` (the installer does not create or fill it) and make sure the app's user can read it.
4. Run the installer again. The file is validated first; if anything is wrong the installer stops and prints the reasons before any systemd unit, Caddy or firewall change (the build, backup and migrations of that run have already happened).

   ```sh
   sudo /opt/dashboard/deploy/install.sh
   ```

Every change to `launcher.yaml` takes effect only through the installer (it also restarts the dashboard service when the file changed, so access lists and the app list apply at once). It writes one systemd unit (`dashboard-app-<id>.service`), the root-owned start script, a Caddy snippet and a polkit rule per app, restarts Caddy when a snippet changed, and removes the files of apps that are no longer listed (their units are stopped first). The system users are kept. A unit that is running keeps running with its old definition until you stop and start it from the launcher.

### Rules the installer enforces

- `id`: `^[a-z][a-z0-9-]{1,31}$`; unique.
- `port`: 1024 to 65535, unique, not 8787.
- `workdir`: absolute, letters, digits, `.`, `_`, `-` and `/` only, no `..`; not a system directory (`/etc`, `/usr`, `/var/log` and so on) and not inside `/opt/dashboard`, `/etc/dashboard` or `/var/lib/dashboard`.
- `user`: `^[a-z][a-z0-9-]{0,30}$`; not `root`, `dashboard` or `caddy`; not an existing login user. An existing system user is accepted only if the launcher created it earlier.
- No newlines or control characters in any text field.

The `start` and `stop` commands are written to `/usr/local/lib/dashboard-launcher/<id>.start.sh` (and `.stop.sh`) and run with `/bin/sh`, so `%` and `$` mean what they mean in a shell and nothing else. The dashboard server never reads or runs these commands: it only runs `systemctl start|stop dashboard-app-<id>.service` for apps listed in the file, and polkit allows the `dashboard` user exactly those verbs on exactly those units.

## Requirements for an app

- It listens on `127.0.0.1` (not `0.0.0.0`) on the configured port, and answers the `health` path with a status below 500 once ready.
- It works under the path prefix `/apps/<id>/`. Either it supports a base path itself (set `stripPrefix: false` and make it serve under `/apps/<id>/`), or it serves from `/` and you leave `stripPrefix: true`; then its own absolute links (`/static/app.js`) would point at the dashboard, so use relative links or configure its base path. A request to `/apps/<id>` is redirected to `/apps/<id>/`.
- It does not need to run as root and only writes below `workdir` (the unit uses `ProtectSystem=strict` and `ReadWritePaths=<workdir>`; `/tmp` is private to the app; home directories are inaccessible, or read-only when `workdir` is under `/home`).
- It starts within `startTimeoutSec`; otherwise the launcher stops it and reports a failure.

## Using it

The Apps button in the top bar appears when you may use at least one app. Start shows the elapsed time while the app comes up; when `minimalMode` is on, a note says the dashboard is in minimal mode (non-critical background jobs are paused until no such app runs). Open shows the app in a full-screen layer with a **Dashboard** button that closes it (the page below stays as it was), the app name, and an **Open without frame** link to `/apps/<id>/`. The layer is part of the dashboard URL (`?app=<id>`), so the browser's Back button closes it and a reload keeps it. Stop asks for confirmation.

If the dashboard restarts while an app runs, the app keeps running and is picked up again (including minimal mode). While an app is starting or running the dashboard checks its unit every 15 seconds; if the unit died, the app shows as failed, minimal mode ends and the users who may use it are notified.

### If the app refuses to be framed

The proxy removes `X-Frame-Options` from the app's responses. If the app sends a `Content-Security-Policy` with `frame-ancestors` that does not allow the dashboard, the layer stays blank. Use **Open without frame** instead; the way back is the browser's Back button (or the installed PWA's shortcut to the dashboard).

## Troubleshooting

| Symptom | Check |
|---|---|
| Installer stops with "launcher.yaml is invalid" | The lines below it name the field and the rule. Fix and re-run. |
| No Apps button | Your user is not in `allowedUsers` (and is not an admin), or the file has no apps. The server logs `launcher.yaml is invalid` at start if it cannot read it (`journalctl -u dashboard`). |
| Start stays "Starting" and then fails | `journalctl -u dashboard-app-<id>` for the app's own output; check that it listens on 127.0.0.1 on the configured port and that `health` answers below 500. |
| Unit fails immediately with status 226 (namespace) | `workdir` does not exist. Create it, then start again. |
| Start does nothing, dashboard log shows "launcher: start failed" | polkit: `systemctl status polkit` (package `polkitd`), and `/etc/polkit-1/rules.d/90-dashboard-launcher.rules` must list the unit. Re-run the installer. |
| `/apps/<id>/` shows "App unavailable (502)" | The app is not running (or still starting) or listens on another port. |
| `/apps/<id>/` shows 401 or 403 | No dashboard session (open the dashboard first), or your user may not use the app. |
| Page loads but styles or scripts are missing | The app uses absolute paths and needs `stripPrefix` or a base path (see above). |
| App changed in `launcher.yaml` has no effect | Re-run `install.sh`, then stop and start the app from the launcher. |
