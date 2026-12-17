# Maintenance (`modules/maintenance`)

Shared household maintenance tasks with intervals, history (who/note/cost), reminders; provides `dated.items`. Scope `shared`, single instance, no network.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | wire types (`WireTask`, `TaskList`, `WireHistory`, `HistoryList`, `Snapshot`), manifest |
| `server/index.ts` | migration 1, routes, `remind` job, `dated.items` answer, pushes |
| `server/dates.ts` | pure `YYYY-MM-DD` math: `addInterval`, `addMonths` (clamps), `daysBetween`, `localDate`, `localHour`, `localMidnightUtc` |
| `client/Tile.svelte` | next 3 tasks from snapshot; days left computed client-side per viewer zone |
| `client/Detail.svelte` | list, add/edit, mark done form, history + cost per year, suggestions |
| `client/format.ts` | `formatDay`, `todayIn`, `dueWords`, `everyWords`, `areaLabel`, `parseCents`, `formatMoney` |
| `tests/` | `routes.test.ts` (routes, dated.items, reminder job), `dates.test.ts`, `client.test.ts`, `server.test.ts` |

## Interfaces

Manifest: no settings/config; job `remind` 3600 s always per module; publishes `query.changed`; provides `dated.items`.

Routes:

| Method path | Level | Body | Answer |
|---|---|---|---|
| GET `/tasks` | view | | `TaskList {today, tasks[]}` sorted by next due; `days` from caller's today |
| POST `/tasks` | edit | title, area(default home), every 1-365 (years <= 50), unit, lastDone?, remindDays? 0-90 \| null, notes | `TaskList` |
| PATCH `/tasks/:id` | edit | any of the above | `TaskList` |
| DELETE `/tasks/:id` | edit | | 204, history removed |
| POST `/tasks/:id/done` | edit | doneOn?, note, costCents? | `TaskList` |
| GET `/tasks/:id/history` | view | | `{entries, years[{year,cents,count}]}` |
| DELETE `/history/:id` | edit | | 204, last done recomputed |

Snapshot (shared, per instance): `{total, tasks: [{id,title,area,nextDue}] <= 12}` sorted by next due. No notes/history.
DB: `m_maintenance_tasks` (last_done effective, base_done = value set at create/edit), `m_maintenance_history` (cost_cents integer).
Store: `notified` map `"<taskId>:<due>:due|soon" -> day sent`.
i18n: `m.maintenance.*`; notify keys `notify.today|overdue|soon` (vars title, days).

## Flow

1. Write -> publish `query.changed` -> push snapshot to every instance -> return fresh `TaskList`.
2. `remind` hourly: from 08:00 in the home zone (first admin's zone, else first user, else UTC; invalid zone -> UTC) notify `due` (today or overdue, once) or `soon` (within `remindDays`, once); prune keys whose due date changed; always push.
3. `dated.items`: next due as all-day item at the asker's local midnight; `toggleUrl` null.

## Invariants / gotchas

- Next due = last done + interval; months/years add months then clamp to month end.
- Mark done with an older `doneOn` logs history but does not move last done. Deleting an entry sets last done = max(base_done, newest remaining entry). PATCH `lastDone` sets both.
- Editor sends `lastDone` only when changed (else `base_done` would be overwritten). Done uses SQL `MAX(last_done, ?)`; handlers read the task row after awaiting. Number inputs bind number|null: coerce before string ops.
- Detail reloads list/history when the pushed snapshot changes.
- "Today" for writes = caller's zone; future dates are 422.
- Dedupe is persisted per task + due date, so mark done re-arms the next cycle.
- Everything is shared: no private data in snapshots.

## Tests

`pnpm check:module maintenance`. Mock host `now` 2026-12-16T09:00Z, users Dana (admin, Berlin), Eli (UTC). Reminder tests cover the default home zone path and invalid zone.

## Extend here

New field: new migration (never edit id 1), `TaskRow`, `WireTask`, route bodies, editor. New reminder rule: `remind` job + keep the `notified` key shape.
