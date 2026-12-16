# Pomodoro (`pomodoro`)

A customizable Pomodoro timer. The timer runs on the server per user, so a phone and a PC show the same state, and a finished phase notifies you even with no tab open.

- **Presets**: named profiles per user (focus, short break and long break minutes, long break every N rounds, auto-start breaks, auto-start focus, daily goal in rounds). Two are seeded: "Classic 25/5/15 every 4" and "Deep work 50/10/30 every 3". One is active; switch only while the timer is idle. Up to 12 presets.
- **Labels**: an optional task label per round; recent labels are offered.
- **Sounds**: end chime (none, bell, soft, digital), volume and optional ticking while focusing, saved per user and synthesized in the browser (Web Audio, no audio files). They play only in an open, visible tab of the owner, and only when a phase ends (not on skip).
- **Stats**: rounds today against the goal, streak of days that met the goal, focus minutes per day (14 days) and minutes per label (7 days), all in your own time zone.
- **Events**: publishes `focus.phase` and `timer.finished`; notifies you when a phase ends (not on skip).
- Without auto-start breaks, a finished focus round leaves the break waiting; press Start to begin it. Skipping focus goes to a short break.

Tile: ring, time left, phase, rounds/goal, start/pause (edit level, owner only). Detail: all controls, label, presets, sound, stats.

No settings: everything lives in the presets.

Rules: import only `@dash/contract`, `@dash/module-kit`, `@dash/ui` and own files. See `docs/agents/modules/pomodoro.md`.
