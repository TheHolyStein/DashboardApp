# Habits (`habits`)

Daily habit checkboxes with streaks and a 12-week history. Habits belong to each user (scope `user`), so every
placed tile shows its owner's habits; on a shared page a viewer sees the owner's snapshot read-only.

- Tile (`client/Tile.svelte`): today's scheduled habits with one checkbox each, and `done/total`.
- Detail (`client/Detail.svelte`): per habit the current and best streak, a 12-week heatmap, the last seven days to tick,
  archive, and (edit, owner) a form to add a habit with its weekdays.
- Settings: none.

## Rules

- A habit is scheduled on the weekdays set in `days_mask` (bit 0 = Monday .. bit 6 = Sunday). Unscheduled weekdays neither
  break nor extend a streak. Today, when not yet done, does not break a streak either.
- Dates are the user's local dates from their saved time zone (UTC when unset). The server reads the zone on each call.
- A check is accepted for today and the previous six days only (422 otherwise).
- The midnight job runs every 10 minutes and re-pushes snapshots whose content changed (the date included). A tile can
  therefore show yesterday's state for up to 10 minutes after the owner's midnight.

## Data

- `m_habits_habits(id, owner_id, title, icon, days_mask, archived)`, `m_habits_checks(habit_id, date)` with the primary key
  `(habit_id, date)`.
- Snapshot: `{ epoch, rev, date, habits: [{ id, title, icon, doneToday, scheduledToday, current }] }`, archived habits left out.

## Routes (`/api/m/habits/`)

- `GET /habits` (view): the caller's habits with streaks and the 84-day heatmap, plus the caller's `date`.
- `POST /habits` (edit): `{ title, icon?, daysMask? }`.
- `PATCH /habits/:id` (edit): any of `{ title, icon, daysMask, archived }`.
- `PUT /habits/:id/check` (edit): `{ date, done }`.

The list responses carry `{ epoch, rev }`. Ids are uuid v7; habits are listed in id order.

## Files

- `manifest.ts`: id, tile sizes, job, exported `Snapshot` and list types.
- `server/streaks.ts`: pure streak and weekday logic. `server/dates.ts`: local dates in a zone, day differences, date checks.
- `server/index.ts`: migration, routes, the midnight job and the snapshot pusher.
- `client/`: `Tile.svelte`, `Detail.svelte`, `model.ts` (snapshot ordering and mapping).
- `fixtures/tile.json`: a snapshot used by the client contract suite.
- `tests/`: streak and date tests (including DST), route tests with a mock clock, and the contract suites.

Run `pnpm --filter @dash/module-habits test`.
