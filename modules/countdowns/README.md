# Countdowns (`countdowns`)

Shows the next few countdowns and birthdays of the instance owner: days left, and for birthdays the age reached.

- **Data:** items the owner adds in the detail pane (private, or shared with everyone), and countdowns requested by other
  modules through `countdown.request` (household items, shared, keyed by `sourceKey`).
- **Settings (per instance):** `max` (1-10, default 4) and `show` (`all`, `birthdays`, `countdowns`).
- **Time:** dates are calendar days (`YYYY-MM-DD`) in the owner's saved time zone. A yearly birthday on Feb 29 falls on
  Feb 28 in non-leap years. Countdowns are removed the day after they pass; a non-yearly countdown cannot be dated in the past.
- **Reminders:** a birthday notifies its owner (everyone, if shared) at 08:00 local, on the day and seven days before. Sent reminders are stored, so a restart does not repeat them.
- **Permissions:** `view` lists the caller's own and shared items. `edit` creates, changes and deletes items the caller
  owns (admins may change household items). Other users' private items answer 404, shared items they do not own 403.

Files:

- `manifest.ts`: id, tile sizes, settings, the refresh job, the events subscribed to. Imported by server and client.
- `server/items.ts`: date math (`nextOccurrence`, `daysUntil`, local day and hour), the shared-only tile snapshot and storage helpers.
- `server/index.ts`: migration, hourly `refresh` job, `countdown.request` handler, `/items` routes.
- `client/`: `Tile.svelte` (read-only; the owner's tile also fetches their private items) and `Detail.svelte` (owner list, add and delete; shared pages show the snapshot only).
- `fixtures/`: tile and detail snapshots used by the tests (no live network).
- `tests/`: contract suites plus `items.test.ts` (date math, snapshot, routes, reminders) and component tests in `client.test.ts`.

Run `pnpm --filter @dash/module-countdowns test`.

Every visible string goes through `t(key, fallback)`.

**Privacy:** the snapshot goes to every viewer of a shared page, so it holds shared items only. The owner's private items
reach the owner's own tile and detail through `GET /items`, never through the snapshot.

**Icons:** countdowns use `timer`, birthdays `calendar`; item icons are validated against the theme icon keys (`ICON_KEYS`).
