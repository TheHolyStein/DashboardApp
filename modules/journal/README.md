# Journal (`journal`)

A private daily journal, one entry per local day and user: mood 1-5, energy 1-5, up to three gratitude lines (200 characters each), free text (10 000 characters) and a prompt of the day. You can write today or edit any earlier day, browse previous entries, see a 30-day mood/energy chart and your writing streak.

- Days are counted in your saved time zone. The prompt is picked from 40 bundled prompts by date (the same on every device); prompts are translatable text.
- Privacy: every route is scoped to the calling user. The pushed snapshot holds only the date and the prompt number, never entries, moods or streaks, so a shared page shows other viewers nothing private (they see the prompt and "This journal is private").
- Tile: today's prompt, whether today is written, streak, mood of the last 7 days as dots. Settings: none.
- Routes (`/api/m/journal/`): `GET overview`, `GET entries` (query `before`, `limit`), `GET entries/:date`, `PUT entries/:date` (edit; saving an all-empty entry removes it), `DELETE entries/:date` (edit). Future days cannot be written.
- Data: table `m_journal_entries (owner_id, date, mood, energy, gratitude JSON, body, updated_at)`.

Run the tests with `pnpm --filter @dash/module-journal test`.
