# Water (`water`)

Personal hydration tracker (scope `user`, one tile per user). Data is private: each user's entries and preferences are scoped by user id. The pushed instance snapshot reaches every viewer of a shared page, so it holds only a revision stamp and the owner's local date, never amounts; the owner's client reads totals, history, streak and prefs from the caller-scoped `GET /overview` and refetches when the stamp changes. Other viewers see a neutral "private" state.

- Tile: progress ring toward the daily goal, goal and streak line, quick-add buttons and Undo (owner at edit level).
- Detail: ring, quick-add, custom amount, undo, 7-day bar chart with goal line, today's entries, 14-day history, settings.
- Preferences (server-side, per user): daily goal (default 2000 ml, 250..10000), 1..5 quick-add sizes (default 150, 250, 500 ml; 10..2000 each), reminders (off by default, wake 8, sleep 22, at most every 90 minutes).
- Days are counted in the user's saved time zone. Streak: consecutive days with at least the current goal; today still open does not break it.
- Reminders: a job runs every 5 minutes. Between wake and sleep hour, if the user is behind the linear pace (goal spread over waking hours) by more than one 250 ml glass, a notification is sent, at most every N minutes, deduped per day and slot.

Routes (`/api/m/water/`): `GET /overview` (view), `POST /entries {ml 1..3000}`, `DELETE /entries/last` (undoes the newest entry of today), `PUT /prefs` (edit).
Tables: `m_water_entries`, `m_water_prefs`. Run tests: `pnpm --filter @dash/module-water test`.
