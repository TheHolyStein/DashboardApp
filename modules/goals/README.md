# Goals (`goals`)

Personal goals with a numeric target, unit, start date and deadline. Log progress entries (amount, note, date) and see percent done, the linear pace expected by today ("ahead/behind by N unit"), milestones (labelled sub-targets) and a done state once the target is reached. Scope `user`, no settings.

- A goal can be marked shared: other household members then see it read-only (tile, progress, history). Only the owner edits or deletes. The pushed snapshot (delivered to every viewer of a shared page) holds only goals marked shared plus a revision; private goals and entries are read by their owner through the caller-scoped `GET /goals`, never pushed.
- Limits: 100 goals per user, 20 milestones per goal, 2000 entries per goal (422 with a UI message).
- Pace is linear from start to deadline in the viewer's time zone; before the start nothing is expected, from the deadline on the whole target.
- Tile: top open goals (nearest deadline first) as progress bars with a tick at the expected pace. Detail: list, add/edit goal, log progress, history, delete (confirm).
- Routes (`/api/m/goals/`): `GET /goals`, `POST /goals`, `PATCH /goals/:id`, `DELETE /goals/:id`, `GET /goals/:id/entries`, `POST /goals/:id/entries`, `DELETE /goals/:id/entries/:entryId`. Writes need `edit`.
- Tests: `pnpm --filter @dash/module-goals test`.
