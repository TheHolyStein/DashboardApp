# goals (`modules/goals`)

Per-user numeric goals with deadline, progress entries, milestones and linear pace; optional sharing read-only with the household. Scope `user`, `multiInstance: false`, no settings.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tiles, `midnight` job; types `SnapshotGoal`, `Snapshot`, `GoalView`, `GoalList`, `Milestone`, `Entry` |
| `server/index.ts` | migration 1, routes, `viewsFor` (visibility, sums, milestones, sort), `pushAll`, job, `onInstanceChange` |
| `server/pace.ts` | pure: `paceOf`, `dayDiff`, `isDate`, `localDate`, `round2` |
| `client/Tile.svelte` | top goals as `Bar` + `Status` (size decides row count) |
| `client/Detail.svelte` | list, goal form (with milestones), log form, history, ConfirmButton deletes; non-owner sees snapshot |
| `client/Bar.svelte`, `client/Status.svelte` | progress bar with expected-pace tick; done/ahead/behind line |
| `fixtures/tile.json` | `Snapshot` fixture |
| `tests/` | `pace`, `routes`, `server` (contract), `client` |

## Interfaces

| Method path | Level | Body | Returns |
|---|---|---|---|
| `GET /goals` | view | - | `GoalList` (own + others' shared) |
| `POST /goals` | edit | `{title, unit?, target>0, start?, deadline, shared?, milestones? [{label, at}] (<=20)}` | `GoalList`; 422 deadline<start, bad date, milestone>target |
| `PATCH /goals/:id` | edit | any subset, at least one | `GoalList`; 404 not owner |
| `DELETE /goals/:id` | edit | - | 204; cascades entries/milestones |
| `GET /goals/:id/entries` | view | - | `Entry[]` newest first; owner or shared goal, else 404 |
| `POST /goals/:id/entries` | edit | `{amount != 0, note?, date?}` | `GoalList`; 422 future date |
| `DELETE /goals/:id/entries/:entryId` | edit | - | 204; 404 |

Tables: `m_goals_goals`, `m_goals_milestones`, `m_goals_entries`. Snapshot per instance owner: `{date, rev, goals[<=12]}`, ONLY the owner's goals with `shared=1` (it reaches every viewer of a shared page). `rev` = `epoch:n`, bumped on every write. The owner's Tile/Detail read the full list (private goals, others' shared) via `GET /goals` and refetch when `rev`/`date` change.

## Flow

Write -> DB -> `rev++` -> `pushAll` (every instance: public snapshot built from its owner's zone; pusher dedupes) -> return fresh `GoalList`. Midnight job (600 s) re-pushes so pace follows the local date.

## Invariants / gotchas

- Ownership: write routes use `ownGoal` (404 for others). Entries visible to non-owners only if `shared = 1`.
- Never put private goals, titles, counts or numbers into a snapshot (test: `host.pushed` has no private text). Unsharing/deleting pushes (rev bump).
- Caps: 100 goals/user, 20 milestones/goal, 2000 entries/goal -> 422 with `details.limit`; Detail shows `m.goals.limit`. `viewsFor` aggregates only goals visible to the caller.
- `percent` is not capped (overshoot); the bar clamps. `delta = progress - expected`, rounded to 2 decimals.
- Open goals sort by deadline, done goals last.
- Time only via `host.now()`; the "today" for pace is the viewer's zone.
- Client api paths never contain `?`.

## Tests

`pnpm --filter @dash/module-goals test` (42 tests): pace/date units, routes (privacy between u1/u2, 403/422/204, zone change via job), client interactions.

## Extend here

Decreasing goals (e.g. weight): add a `direction` column via migration 2 and adapt `paceOf` and `done`. New field: extend row types, `viewsFor`, zod bodies, form, fixture.
