# Breathe (`modules/breathe`)

Per-user guided breathing. Session runs client-side; finished sessions are POSTed. Id `breathe`, 0.1.0, scope `user`, `multiInstance: false`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | settings (pattern, minutes, custom timings, reminder), `Snapshot`, `History`, `PATTERNS`, job `tick`, subscribes `focus.phase` |
| `server/index.ts` | migration 1, `setup`, `tick` job (push all + reminders), `on['focus.phase']`, `POST /sessions`, `GET /history` |
| `server/time.ts` | `localParts(date, tz)` (day, minutes, weekday 1-7), `weekStart`, `streakOf`, `reminderSlot` |
| `client/breathing.ts` | pure: `timingOf(pattern, settings)`, `stepAt(timing, elapsedSec)` -> phase, count, scale; `mmss` |
| `client/clock.svelte.ts` | `useClock(running, stepMs)` reactive now |
| `client/Tile.svelte` | streak, minutes this week, suggestion, Start button (opens detail) |
| `client/Detail.svelte` | pattern picker, length, runner (circle + text), history |
| `fixtures/tile.json` | sample `Snapshot` |
| `tests/{server,routes,time,client}.test.ts` | contract suites, routes/job/event, pure helpers, components |

## Interfaces

Snapshot (to the owner's instances, also seen by shared-page viewers, so nothing private): `{ suggest, version, day }`; `version` = opaque per-owner counter (store `ver:<user>`) bumped per session, `day` = owner's local day; tile refetches `GET /stats` when either changes. `Stats = { streak, minutesWeek, sessionsToday }` is caller-scoped.

HTTP:
- `POST /sessions` level `view` (listed in `viewWrites`): body `{ pattern: box|relax|calm|custom, seconds: int 30-720 }`. Own-record write keyed by `req.user.id`, changes nothing shared, so no `edit` needed. Returns Stats, bumps `ver`, pushes snapshot. 429 (`rate_limited`) after 50 sessions per user and local day.
- `GET /stats` level `view`: caller's `Stats`.
- `GET /history` level `view`: `{ stats: Stats, sessions: [{id, at, seconds, pattern}] }` (last 30, own).

Bus: subscribes `focus.phase` (`break` sets store `suggestUntil` = now + 5 min; any other phase clears it); no publishes. Household-wide by design (accepted): the event has no user id, so every instance gets `suggest`.

Notify: `m.breathe.notify.title`/`.body`, `userIds [owner]`, `dedupeKey breathe:<user>:<day>:<slot>`.

DB: `m_breathe_sessions (id, user_id, started_at ISO UTC, seconds, pattern, day)` (+ indexes; migration 2 adds `day` = local day of the user's zone at logging, backfilled from UTC date). Stats use `SELECT DISTINCT day` and `SUM ... day >= monday`, exact for any history length. Store: `suggestUntil`, `slot:<userId>`.

## Flow

1. `tick` (30 s): push every owner's snapshot (pusher dedupes; also expires `suggest`), then `remind`.
2. `remind`: owner's first instance settings; if enabled, weekday (unless `reminderWeekdaysOnly` is false), inside [start,end) hours in the user zone: slot = floor((min - start)/every). Store `slot:<user>` = `day:slot`; same value -> skip. Notify only if within 5 min of the slot start (later first sight is recorded silently, so boot/enabling mid-slot does not fire).
3. Stats: distinct stored local days; streak = consecutive days ending today or yesterday; minutes this week = Monday-to-today seconds / 60 rounded.
4. Client: Begin sets `startedAt`; 100 ms clock; `stepAt` gives phase, count, circle scale; at length the effect posts and reloads history. Stop discards.

## Invariants / gotchas

- Only completed sessions are logged; `started_at = now - seconds`.
- Reduced motion: CSS disables circle transform and transition; text count stays.
- Runner and history only for `isOwner`; no `data-edit` controls (own-state writes).
- Settings schema `.refine`s `reminderEndHour > reminderStartHour` so a reminder cannot silently never fire.
- Settings come from the owner's first instance; invalid -> defaults.
- No `Date.now()` in server code; client uses `Date.now()` only for the local countdown origin.

## Tests

`pnpm --filter @dash/module-breathe test`. Routes use `createMockHostWithSetup(server, {now})`, `setUsers/setInstances`, `advance`, `notified`, `pushed`; jobs and `on` called directly.

## Extend here

- New pattern: add to `PATTERNS` and `timingOf`, label key in Detail, test in `time.test.ts`.
- New stat: extend `Snapshot` and `statsOf`; update fixture.
