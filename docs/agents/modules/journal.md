# Journal (`modules/journal`)

Private per-user daily journal. Scope `user`, `multiInstance: false`, no settings, version 0.1.0.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | manifest, `midnight` job; constants `PROMPT_COUNT`(40), `TEXT_MAX`, `GRATITUDE_*`; types `Snapshot`, `Entry`, `Overview`, `EntryAnswer`, `EntryList`, `DaySummary`, `ListItem` |
| `server/index.ts` | migration 1, `setup`, `jobs.midnight`, `onInstanceChange`, routes |
| `server/dates.ts` | `localDate(at, zone)`, `addDays`, `dayDiff`, `isDate` (UTC-text arithmetic) |
| `server/logic.ts` | `promptIndex(date)`, `writingStreak(days, today)` (pure) |
| `client/Tile.svelte`, `Detail.svelte` | tile (prompt, written, streak, 7 dots), detail (editor, chart, history) |
| `client/prompts.ts` | `prompts(t)`: 40 literal `t('m.journal.prompt.N', ...)` calls |
| `client/model.ts` | `dayPoint`, `ratingPoints`, `parseRating` |
| `fixtures/tile.json` | snapshot `{date, promptIndex}` |
| `tests/{routes,logic,client,server}.test.ts` | route/privacy, pure logic, components, contract suite |

## Interfaces

Routes (all scoped by `req.user.id`): `GET /overview` view -> `Overview {date, promptIndex, today, streak, best, week[7], chart[30]}`; `GET /entries` view, query `before?`, `limit` (1-100, 30) -> `{items[{date,mood,energy,preview}], next}`; `GET /entries/:date` view -> `{date, promptIndex, entry|null}`; `PUT /entries/:date` edit, body `{mood 1-5|null, energy, gratitude[<=3 x <=200], text <=10000}` -> same answer, all-empty deletes; 422 on bad date/body/future day; `DELETE /entries/:date` edit -> 204.

DB: `m_journal_entries` PK `(owner_id, date)`.

Snapshot (public by design): `{date, promptIndex}` per instance, date in the instance owner's zone.

## Flow

1. Tile: snapshot gives date+prompt; owner calls `GET /overview` on mount, on `visibilitychange` and when the pushed date changes. Non-owner: no calls, "private" text.
2. Detail (owner): overview + list, `select` loads a day, `save`/`remove` via `serial`, then refresh.
3. `midnight` job (600 s) pushes snapshots; pusher dedupes.

## Invariants / gotchas

- A shared page delivers an instance's snapshot to every viewer: NEVER put entry data, moods, streak or `written` in the snapshot. Private data only through caller-scoped routes.
- Every SQL filters `owner_id`; other users' dates look empty (no 404 leak).
- Prompt index = days since 1970-01-01 mod 40; list order in `prompts.ts` must not change once shipped (changes past prompts). Length must equal `PROMPT_COUNT`.
- Streak: today unwritten does not break it (run ends yesterday). Chart/date labels formatted with zone `UTC` on noon-UTC points so the day never shifts.
- No `Date.now()`; zone from `host.users()` per call.

## Tests

`pnpm --filter @dash/module-journal test`. Mock users `u1` (Pacific/Auckland), `u2` (UTC); two-user privacy tests cover routes and snapshots.

## Extend here

- New field: migration id 2 (never edit 1), extend `Entry`, `PutEntry`, `toEntry`, Detail form, tests, README.
- New prompt: append to `prompts.ts`, bump `PROMPT_COUNT` (reshuffles future days), add German string.
