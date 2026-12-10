# Focus (`focus`)

A focus timer: work rounds and breaks, every fourth break long. The state lives on the server per user, so a
timer started on the phone shows the same on the PC. The client counts down locally from the server's `endsAt`.

- Tile (2×2, min 2×1): the time left, a progress ring, and one primary control (start, pause or resume).
- Detail: all controls (skip, reset), today's completed rounds and a 14-day bar chart of focus minutes.
- Settings: focus, break and long-break minutes, the long break cadence, and whether the next phase starts by itself.
- Publishes `focus.phase` on every phase change and `timer.finished` (label `Focus` or `Break`) when a phase ends.
  A finished focus round also notifies its owner and is logged to `m_focus_sessions`.
- Routes: `POST /action` (edit) with `{ type: start | pause | resume | skip | reset }`, `GET /stats?days` (view, 1–90).

Rules: skip does not count a round, log a session or publish `timer.finished`. A new local day (in the owner's
time zone) resets `completedToday`. Session start times are approximated as the end minus the work length.

- `manifest.ts`: id, tile sizes, settings, the tick job, events.
- `server/machine.ts`: the pure timer transition (`step`). `server/index.ts`: state, jobs, routes, events.
- `client/`: `Tile.svelte`, `Detail.svelte`, `Ring.svelte`, and the countdown helpers in `timer.ts`.
- `tests/`: the machine, routes and component tests, plus the shared contract suites.

Run `pnpm --filter @dash/module-focus test`.
