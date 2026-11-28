# Countdowns (`countdowns`)

Shows the next few countdowns and birthdays of the instance owner: days left, and for birthdays the age reached.

- **Data:** items the owner adds in the detail pane (private, or shared with everyone), and countdowns requested by other
  modules through `countdown.request` (household items, shared, keyed by `sourceKey`).
- **Settings (per instance):** `max` (1-10, default 4) and `show` (`all`, `birthdays`, `countdowns`).
- **Time:** dates are calendar days (`YYYY-MM-DD`) in the owner's saved time zone. A yearly birthday on Feb 29 falls on
  Feb 28 in non-leap years. Countdowns are removed the day after they pass.
- **Reminders:** a birthday notifies its owner (everyone, if shared) at 08:00 local, on the day and seven days before.
- **Permissions:** `view` lists the caller's own and shared items. `edit` creates, changes and deletes items the caller
  owns (admins may change household items). Other users' private items answer 404, shared items they do not own 403.

Files:

- `manifest.ts`: id, tile sizes, settings, the refresh job, the events subscribed to. Imported by server and client.
- `server/items.ts`: date math (`nextOccurrence`, `daysUntil`, local day and hour), the tile snapshot and storage helpers.
- `server/index.ts`: migration, hourly `refresh` job, `countdown.request` handler, `/items` routes.
- `client/`: `Tile.svelte` (read-only) and `Detail.svelte` (owner list, add and delete; shared pages show the snapshot only).
- `fixtures/`: tile and detail snapshots used by the tests (no live network).
- `tests/`: contract suites plus `items.test.ts` (date math, snapshot, routes, reminders) and component tests in `client.test.ts`.

Run `pnpm --filter @dash/module-countdowns test`.

Every visible string goes through `t(key, fallback)`. The snapshot is shared with every viewer of a shared page, so it holds
only titles, dates and counts the owner placed on that page.
