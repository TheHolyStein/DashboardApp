# Breathe

Guided breathing sessions. Pick a pattern (box 4-4-4-4, relax 4-7-8, calm 5-5, or your own timings) and a length of 1 to 10 minutes; an expanding circle and a phase and count text guide you. With reduced motion the circle does not scale, only the text and count show. The session runs in the browser; a finished session is saved to your own log. The tile shows your streak (days in a row) and minutes this week.

When a Focus break starts, the tile shows "Break time: breathe?" for five minutes. This is household-wide: the Focus event carries no user, so every user's Breathe tile shows it.

Streak and minutes are read per user from the server, never pushed in the shared tile data. At most 50 sessions per day are logged.

## Settings (per tile)
- Pattern and session minutes: defaults for the runner.
- Custom timings: breathe in, hold, breathe out, hold empty (seconds).
- Break reminder (off by default): every N minutes between a start and end hour, in your time zone, on weekdays only unless you switch that off. The end hour must be later than the start hour (saving is rejected otherwise). One notification per slot.
