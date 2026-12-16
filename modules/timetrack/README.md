# Timetrack (`timetrack`)

Per-user time tracking. Create projects (name, colour from the theme palette, archivable), run one timer at a time (starting another project stops the current one), add manual entries, and edit or delete entries.

- Tile: running project, elapsed time, today's total, one start/stop button (edit level, owner only).
- Detail: projects with today / this week (ISO week) totals, 14-day bar chart of total hours per day, plus a per-project list for the 14 days, entries list, CSV download.
- Entries spanning midnight are split by local day (the user's time zone) in all totals.
- CSV export (`GET /api/m/timetrack/export`): the caller's own entries; text cells starting with `= + - @` get a leading quote (spreadsheet formula injection guard).
- No settings. Data is private to each user.
