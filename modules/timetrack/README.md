# Timetrack (`timetrack`)

Per-user time tracking. Create projects (name, colour from the theme palette, archivable), run one timer at a time (starting another project stops the current one), add manual entries, and edit or delete entries.

- Tile: running project, elapsed time, today's total, one start/stop button (edit level, owner only).
- Detail: projects with today / this week (ISO week) totals, 14-day bar chart of total hours per day, plus a per-project list for the 14 days, entries list, CSV download.
- Entries spanning midnight are split by local day (the user's time zone) in all totals.
- CSV export (`GET /api/m/timetrack/export`): the caller's own entries; text cells starting with `= + - @` get a leading quote (spreadsheet formula injection guard).
- A forgotten timer is cut at 24 hours when stopped (with a hint); a manual entry that overlaps another entry is rejected. The running entry can be corrected (start, project, note).
- No settings. Data is private to each user. The pushed tile snapshot holds only a revision and whether a timer runs, so on a shared page other viewers see just "A timer is running"; projects, times and totals come from caller-scoped routes and only the owner's client reads them.
