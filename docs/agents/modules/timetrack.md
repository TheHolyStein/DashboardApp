# Timetrack (`modules/timetrack`)

Per-user time tracker: projects, one running timer per user, manual entries, day/week totals, CSV export. Module id `timetrack`, version 0.1.0, scope `user`, `multiInstance: false`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, `COLORS` palette, types `Project`, `Running`, `Snapshot`, `Entry`, `Overview`, job `rollover` |
| `server/index.ts` | `defineServer`: migration 1, `setup`, `rollover` job, `onInstanceChange`, routes, `commit` (snapshot + rev + push) |
| `server/time.ts` | zone helpers: `localDay`, `localToUtc`, `toLocalInput`, `dayStart`, `lastDays`, `isoWeekStart`, `sinceDay`, `splitByDay` |
| `server/totals.ts` | `aggregate(rows, nowMs, tz, today, days)` -> today/week/byDay per project (running row counts to now) |
| `server/csv.ts` | `csvCell`, `csvLine` (quote, formula guard) |
| `client/Tile.svelte` | running timer + today + start/stop (`data-edit`) |
| `client/Detail.svelte` | projects CRUD, timer controls, chart, entries, CSV link |
| `client/EntryForm.svelte` | add/edit entry form (wall times) |
| `client/format.ts` | `accept`, `hms`, `hm`, `elapsedMs`, `todayMs`, `quickProject`, `EMPTY_SNAPSHOT` |
| `client/chart.ts` | `totalPoints` (daily total hours), `projectTotals` (per project over 14 days) |
| `client/clock.svelte.ts` | 1 s `now` only while a timer runs |
| `tests/{routes,time,client,server}.test.ts`, `fixtures/tile.json` | tests, snapshot fixture |

## Interfaces

- Settings/config: none. `jobs: rollover` every 60 s (module). `publishes/subscribes: []`.
- Snapshot (pushed to the owner's instances; a shared page delivers it to every viewer, so it is public): `{epoch, rev, running: boolean}`. `State` (private, `GET /state` and the timer-route answers): `{epoch, rev, dayStart, todayDoneMs, running: {entryId, projectId, startedAt}|null, lastProjectId, projects: active Project[], capped?}`. `rev` rises only when the private content changes (JSON compare), `epoch` per boot. Tests assert no project name/note/id appears in `host.pushed`.
- Routes (`/api/m/timetrack`): `GET /state`, `GET /overview` view; `POST /projects {name,color}`, `PATCH /projects/:id {name?,color?,archived?}` (archiving stops its timer), `DELETE /projects/:id` (deletes entries), `POST /timer/start {projectId}` (stops current, no-op on same project), `POST /timer/stop`, `POST /entries {projectId,start,end,note}`, `PATCH /entries/:id`, `DELETE /entries/:id`: all edit. Timer routes return the State (`capped: true` when a forgotten timer was cut at 24 h); patch/delete 204. `GET /export` view -> `BinaryResponse` text/csv.
- Entry times in bodies are `YYYY-MM-DDTHH:mm` wall times in the owner's zone; the server converts. Limits: end after start, not in future (+60 s), <= 24 h, 50 projects.
- DB: `m_timetrack_projects (id, user_id, name, color, archived, created_at)`; `m_timetrack_entries (id, user_id, project_id, start_at, end_at NULL, note, created_at)`; partial unique index `(user_id) WHERE end_at IS NULL` = one running timer.

## Flow

0. Stop (route, switch, archive) ends the entry at now, at most start + 24 h. Manual create/patch reject overlaps with another entry of the user (409 `conflict`; a running entry is open-ended). A running entry is patchable but takes no `end`.
1. Mutating route: read zone (`host.users()`), do sync DB work (timer start/stop in one transaction), then `commit`: rebuild snapshot, bump rev if changed, push to the owner's instances.
2. `rollover` job and instance `added` also `commit` (day change, boot).
3. Client Tile/Detail (owner only) read `GET /state` at mount and when the pushed rev/epoch is newer than the held one, keep it via `accept`; the edit form sends only changed fields (no truncation of seconds); elapsed = now - `startedAt`; today = `todayDoneMs` + running part since `max(startedAt, dayStart)`.
4. Detail loads `/overview` on mount and whenever snapshot rev changes; totals grow client-side with the running timer.

## Invariants / gotchas

- Every query filters by `req.user.id`; ids from params are re-checked against the owner (404 otherwise).
- Totals split by local day via `splitByDay`; week = ISO week (Monday) in the user's zone; unknown zone falls back to UTC.
- Chart: one series of true total hours per day (`Chart` cannot stack, so per-project values are a text list with swatches, not chart series).
- Shared pages: viewers get only the public snapshot; Tile/Detail show "A timer is running"/idle, no controls and make no caller-scoped calls when `!isOwner`.
- CSV: BOM + CRLF; cells starting `= + - @ TAB CR` get a leading `'`.
- i18n keys `m.timetrack.*` (literal keys, colours in an explicit map).

## Tests

`pnpm --filter @dash/module-timetrack test`. Routes use mock host (`now` 2026-01-07, Europe/Berlin zone cases), privacy between u1/u2, CSV escape, rollover push. Client tests use fake timers and a stub `ModuleApi`.

## Extend here

- New colour: add to `COLORS` in `manifest.ts` and the `colorLabels` map in `Detail.svelte` (and a theme token).
- New total: extend `aggregate` + `Overview`; test in `tests/routes.test.ts`.
- New table/column: add migration id 2, never edit 1.
