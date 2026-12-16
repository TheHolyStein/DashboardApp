# Goals (`goals`)

Personal goals with a numeric target, unit, start date and deadline. Log progress entries (amount, note, date) and see percent done, the linear pace expected by today ("ahead/behind by N unit"), milestones (labelled sub-targets) and a done state once the target is reached. Scope `user`, no settings.

- A goal can be marked shared: other household members then see it read-only (tile, progress, history). Only the owner edits or deletes. Unshared goals and their entries never leave the owner.
- Pace is linear from start to deadline in the viewer's time zone; before the start nothing is expected, from the deadline on the whole target.
- Tile: top open goals (nearest deadline first) as progress bars with a tick at the expected pace. Detail: list, add/edit goal, log progress, history, delete (confirm).
- Routes (`/api/m/goals/`): `GET /goals`, `POST /goals`, `PATCH /goals/:id`, `DELETE /goals/:id`, `GET /goals/:id/entries`, `POST /goals/:id/entries`, `DELETE /goals/:id/entries/:entryId`. Writes need `edit`.
- Tests: `pnpm --filter @dash/module-goals test`.
