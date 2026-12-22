# Pomodoro (`modules/pomodoro`)

Customizable per-user Pomodoro timer built on the `focus` design (server-owned state, pure `step`, `epoch`/`rev`, `exclusive()` chain, catch-up ticks). Presets, labels, sound prefs, stats. Module id `pomodoro`, version 0.1.0, scope `user`, `multiInstance: false`, empty `settings`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, `presetFields`/`soundPrefs` zod schemas, `Preset`, `SoundPrefs`, `Phase`, `Snapshot`, `PresetList`, `Stats`, empty `settings`, job, events |
| `server/index.ts` | `defineServer`: migration 1, `setup`, `tick` job, `onInstanceChange`, all routes, state/config/rev persistence, notify/publish |
| `server/machine.ts` | pure `step(state, action, now, params)`; `IDLE`; `State`, `Action`, `Params`, `PhaseEvent` |
| `server/stats.ts` | `m_pomodoro_sessions` access (`logSession`, `sessionsSince`, `statsSince`), `computeStats` (days, labels, streak) |
| `server/time.ts` | `localDay`, `lastDays`, `sinceDay` (copy of focus) |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | ring, time left, phase, rounds/goal, primary control (`data-edit`) |
| `client/Detail.svelte` | controls, label input (+ datalist), loads `/stats` and `/presets` |
| `client/Presets.svelte` | preset list, use/edit/delete (`ConfirmButton`), editor form validated with `presetFields` |
| `client/SoundSettings.svelte` | kind/volume/tick, saves `PUT /sound` on change, test button |
| `client/StatsView.svelte` | today/goal, streak, 14-day `Chart`, per-label list |
| `client/live.svelte.ts` | `useLive(getData, canHear, getApi)`: held snapshot via `accept`, `mine` from `GET /mine` (refetched on rev change), 1 s clock, chime on observed phase end, work ticking |
| `client/sound.ts` | Web Audio synthesis: `playChime`, `playTick`, `unlockAudio`, `chimeOnce`; all guard a missing `AudioContext` |
| `client/timer.ts` | `IDLE_SNAPSHOT`, `remainingSec`, `displaySec`, `fractionOf`, `isWaiting`, `phaseLabel`, `mmss`, `accept`, `phaseEnded` |
| `client/clock.svelte.ts`, `client/Ring.svelte` | copies of focus |
| `fixtures/tile.json` | sample `Snapshot` |
| `tests/` | `machine`, `stats`, `routes`, `client`, `server` (contract suites) |

## Interfaces

Snapshot (pushed to the owner's instances, returned by `POST /action`):
`{ epoch, rev, phase: idle|work|break, long, endsAt, pausedRemainingSec, totalSec, completedToday, round, goal }`. Snapshots reach every viewer of a shared page, so label, preset name and sound are NOT in it (see `GET /mine`). `totalSec` is the phase length (idle: next focus length). A break waiting to start: `endsAt null`, `pausedRemainingSec === totalSec`.

HTTP:
- `POST /action` edit: `{ type: start|pause|resume|skip|reset, label? }` (`tick` 422; label only used by `start`: absent keeps, `''` clears). Returns Snapshot.
- `GET /mine` view: `Mine { epoch, rev, label, preset (active), sound }`, caller-scoped. Clients refetch it when the snapshot `rev` moves.
- `GET /presets` view: `PresetList { epoch, rev, activeId, presets, labels }`.
- `POST /presets` edit (full `presetFields`, max 12), `PATCH /presets/:id` edit (subset, non-empty), `PUT /presets/active` edit `{id}`: return `PresetList`. `DELETE /presets/:id` edit: 204.
- Errors: unknown id 404; switch/delete-active while not idle 409; last preset delete 422; bad body 422.
- `PUT /sound` edit `{ kind, volume 0-100, tick }`: returns `PresetList` plus `sound`.
- `GET /stats` view, `days` 1-90 default 14: `{ epoch, rev, days[{date,minutes,rounds}], labels[{label,minutes}], streak, today{rounds,goal} }`.

Bus: `focus.phase { phase }` on every phase change (short and long breaks are `break`); `timer.finished { id, label: 'Focus'|'Break' }` per ended phase. Notify (owner only, not on skip): `m.pomodoro.notify.workEnded` / `breakEnded`, `dedupeKey pomodoro:<id>`.

DB migration 1: `m_pomodoro_sessions (id PK, user_id, started_at ISO, minutes, label NULL)` + index `(user_id, started_at)`.
Store: `state:<user>` (State + local `day`), `cfg:<user>` (`{activeId, presets, sound, labels}`; absent = seeded defaults `classic`/`deep`), `rev:<user>`.

## Flow

1. `setup`: restore `rev:*`, create pusher and epoch. All mutations (action, preset/sound routes, tick, instance change) run in `exclusive()`.
2. `transition`: load cfg + state, `normalise` (new local day resets `completedToday` virtually), fold `step` with the active preset's params, skip write if `sameStored`. Else write, `bump` rev (after the write), persist rev, remember a started label (recent labels, max 8), announce events, publish `focus.phase`, push to the owner's instances.
3. `mutateConfig`: read-modify-write of `cfg:`, one rev bump, push new snapshot (only idle `totalSec` and `goal` come from the preset; preset name and sound are never in it, read them via `GET /mine`).
4. `tick` job (5 s): first run pushes every instance, then `[{tick}]` for each `state:*`.
5. Client: `useLive` accepts snapshots (`accept`), counts down from `endsAt`; when a newer snapshot follows a phase whose `endsAt` had been reached (2 s slack) in a visible tab of the owner, it plays the chime once per `epoch:rev` (`chimeOnce`, so tile + detail do not double). Work ticking: 1 s interval while work runs, at most one tick per wall second.
6. Detail reloads `/stats` and `/presets` when `round`/`phase` change.

## Invariants / gotchas

- `Mine` type in `manifest.ts`; `IDLE_MINE` in `client/timer.ts`.
- Same revision rule, epoch rule and `exclusive()` rule as focus (see `focus.md`). Any new read-modify-write of `state:`/`cfg:` goes through `exclusive`.
- Phase length is frozen in `totalSec` at phase start; editing the active preset affects the next phase only.
- `skip` from work always goes to a short break and never counts a round, session, event or notify.
- Auto-start breaks off: work end creates a break phase in the waiting state (client shows Start, not Resume/Paused). Auto-start work off: break end goes idle.
- Session minutes = `totalSec/60` of the ended work phase; `started_at = end - minutes` (approximate when paused).
- Streak uses the current goal for all past days; counts back from today, or from yesterday if today is unmet (365 day cap).
- Preset switch/delete-active only while idle (409). Edit routes only for the caller's own data; shared-page viewers (`isOwner` false) get no controls, no caller-scoped calls and no sound.
- Sound is client-only synthesis; `AudioContext` missing (jsdom) is a silent no-op. `unlockAudio()` is called from Start clicks (autoplay policy).
- Privacy: snapshots hold no label/preset name/sound; a test asserts none appears in `host.pushed`, published events or notifications. Owner tile/detail load `/mine` in `useLive` (only when `isOwner`).
- Label lifetime: kept across rounds until `reset` (clears it) or a `start` with `label: ''`; shown on the owner's tile and Detail (input seeded from `/mine`).
- Outage: in `tick`, a phase that ended more than `STALE_MS` (2 min) before `now` is logged/notified once, then the timer goes idle (no chained break/work).
- i18n keys: `m.pomodoro.*` (see `client/*.svelte`), notify keys `m.pomodoro.notify.workEnded|breakEnded`.

## Tests

- `pnpm --filter @dash/module-pomodoro test`; `pnpm check:module pomodoro`.
- `machine.test.ts` pure `step`; `stats.test.ts` time helpers + `computeStats`; `routes.test.ts` mock host/router (privacy, 403/422/404/409/204, tick, presets, sound, midnight in Asia/Kolkata); `client.test.ts` helpers, stubbed `AudioContext`, Tile/Detail; `server.test.ts` contract suite.

## Extend here

- New preset field: add to `presetFields` (and `Preset`), `patched()` in `server/index.ts`, `Params` + `step` if it affects timing, `Presets.svelte` form, tests.
- New sound kind: add to `soundKinds`, a branch in `playChime`, a label in `SoundSettings.svelte`.
- New stats field: extend `Stats`, `computeStats`, `StatsView.svelte`.
- New table column: add migration `id: 2` (never edit 1).
