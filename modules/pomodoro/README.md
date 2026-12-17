# Pomodoro (`pomodoro`)

A customizable Pomodoro timer. The timer runs on the server per user, so a phone and a PC show the same state, and a finished phase notifies you even with no tab open.

- **Presets**: named profiles per user (focus, short break and long break minutes, long break every N rounds, auto-start breaks, auto-start focus, daily goal in rounds). Two are seeded: "Classic 25/5/15 every 4" and "Deep work 50/10/30 every 3". One is active; switch only while the timer is idle. Up to 12 presets.
- **Labels**: an optional task label per round; recent labels are offered. The label lasts until you reset the timer or start a round with an empty label; it is shown on your tile and in the detail, so it never carries over unseen.
- **Sounds**: end chime (none, bell, soft, digital), volume and optional ticking while focusing, saved per user and synthesized in the browser (Web Audio, no audio files). They play only in an open, visible tab of the owner, and only when a phase ends (not on skip).
- **Stats**: rounds today against the goal, streak of days that met the goal, focus minutes per day (14 days) and minutes per label (7 days), all in your own time zone.
- **Events**: publishes `focus.phase` and `timer.finished`; notifies you when a phase ends (not on skip).
- Without auto-start breaks, a finished focus round leaves the break waiting; press Start to begin it. Skipping focus goes to a short break.

Privacy: the pushed tile data (also shown to viewers of a shared page) holds only phase, time left, rounds and goal. Your task label, preset names, sound settings, recent labels and stats are loaded by your own client from owner-only routes and are never shown on a shared page.
After a server outage, a phase that ended more than 2 minutes ago is counted and notified once, then the timer goes idle (nothing is started on its own).

Tile: ring, time left, phase, rounds/goal, start/pause (edit level, owner only). Detail: all controls, label, presets, sound, stats.

No settings: everything lives in the presets.

Rules: import only `@dash/contract`, `@dash/module-kit`, `@dash/ui` and own files. See `docs/agents/modules/pomodoro.md`.
