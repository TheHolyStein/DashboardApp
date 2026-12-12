# Release checklist (plan 09, R4 and R6)

For the owner, on the Futro and a phone. Nothing here has been run yet: `baseline.md` holds only a dev-machine proxy. Record every number in `docs/ops/baseline.md` under a new heading "Futro (date)". Any miss: note it, then fix through the normal branch cycle and measure again.

Setup for all runs: every module enabled, all three themes installed, two users, realistic data. Seed a scratch data directory with `pnpm seed:demo <dir> --force` (500 events, 300 todos, 30 days of samples, recipes with a plan, a basket). Never seed `/var/lib/dashboard`; the tool refuses it. Pantry has no seed data: add a handful of items by hand in the app first.

## R4: device performance and resilience

Rerun the proxy script first: it stops nothing, so stop the real service or give it another port (`sudo systemctl stop dashboard`, or `PORT=8799`).

```
IDLE_SECONDS=900 tools/perf/run-proxy.sh
```

It prints idle RSS and CPU every 10 s, the load result, the database size and the bundle sizes, then deletes its scratch directory. The plan's own commands also work: `pidstat -p $(pgrep -f apps/server/dist/main.js) 60 15`, `npx autocannon -c 20 -d 30 -H "Cookie: dash_sid=..." http://127.0.0.1:8787/api/pages`.

- [ ] **Idle:** nobody connected for 15 min: CPU < 2 %, RSS < 200 MB.
- [ ] **Viewing:** one phone and one PC on a full page: CPU < 10 % average, RSS < 250 MB.
- [ ] **Load:** 20 connections for 30 s on `/api/pages` with a session: p99 < 150 ms, no errors.
- [ ] **Front end:** Lighthouse (mobile preset, over Tailscale) on the dashboard: performance >= 85, interactive < 2 s on the owner's phone. Shell JS < 150 KB gzip and each module chunk < 60 KB gzip (`node tools/perf/bundle.mjs`; there is no budget step in CI).
- [ ] **Scenes:** each theme's `full` scenes on the phone hold >= 28 fps, or the governor drops intensity within 5 s.
- [ ] **Disk writes:** `iostat` over 1 h idle: < 50 MB written. Database size after seeding < 150 MB (`du -sh /var/lib/dashboard/dashboard.sqlite*`).
- [ ] **Time zone (Review Focus 1):** create a weekly 09:00 event; move the clock across the next DST change in a test profile; 09:00 stays 09:00 in the UI and on a synced phone.
- [ ] **Offline (Review Focus 2):** block outbound internet for 10 min (`ufw deny out` test rule): tiles show "offline since", no error storm in the journal, CPU < 5 %. Unblock: all tiles fresh within 2 min, jobs spread out.
- [ ] **Conflicts (Review Focus 3):** edit one event on the phone calendar app and in the web UI inside one sync window: one side gets a conflict, nothing is lost silently.
- [ ] **Power loss (Review Focus 4):** pull the plug while adding todos in a loop; boot; `doctor` all OK; `PRAGMA integrity_check` is `ok`; no duplicate derived todos.
- [ ] **Phone (Review Focus 5):** lock for 10 min, switch Wi-Fi to mobile data, unlock: tiles current within 5 s without reload.
- [ ] **Launcher:** start the placeholder app from `launcher.yaml`: minimal mode on, Open works, back works, stop restores jobs.

### Kitchen modules and language (new since the plan)

- [ ] **Recipes import:** paste the URL of a real recipe page: title, image, ingredients and steps arrive; the image is served from the dashboard, not the origin; a page that is not a recipe fails with a clear message and leaves no stray image file.
- [ ] **Planner:** drag a recipe onto a day; mark leftovers; planned nutrition totals show for the week; the planner shows the correct "today" after midnight without reload.
- [ ] **Basket:** add the week's plan to the basket; items covered by pantry stock are subtracted; "Buy anyway" brings one back; ticking items and "put into pantry" moves them to stock.
- [ ] **Pantry:** add, change and remove stock; the `pantry.stock` figure in the basket updates; a second user sees the same household stock.
- [ ] **German UI:** set the phone or browser language to German, reload: shell, kitchen modules and settings show German text, the German file loads only for German users (network tab: no `de-*.js` request with English), switching back gives English.
- [ ] **Briefing:** the briefing tile lists today's todos and meals (dated items) in the right order.

## R6: release (owner)

- [ ] `pnpm check && pnpm build && pnpm e2e` green on `main`.
- [ ] **Fresh-install rehearsal:** wipe a VM or spare disk and follow only `docs/ops/setup-guide.md` to a working dashboard. Time it and write the time into `baseline.md`.
- [ ] **Update rehearsal on the Futro** (real data): from the running version, `git pull && sudo ./deploy/install.sh`. Check that a pre-migration backup exists (`docs/ops/backup-restore.md`). Then roll back by the steps in `docs/ops/update-and-rollback.md`, verify the dashboard, roll forward again, verify again.
- [ ] **Backup drill:** back up, copy to the NAS, wipe the data folder, restore from the NAS copy using only the guide; record the date in `baseline.md`.
- [ ] **Tag:** move the CHANGELOG "Unreleased" section under `## [1.0.0] - <date>`, commit, then `git tag -a v1.0.0 -m "v1.0.0" && git push origin v1.0.0`.
- [ ] **Hand-over notes:** tailnet URL; the off-box copy of `/etc/dashboard/secret.key`; the ops docs index (`docs/ops/`); open configuration items from spec section 12 (NAS model and credentials, home location, tide point, router adapter, Skills App entry, stock API key).
