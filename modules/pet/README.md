# Pet (`pet`)

One shared virtual pet per household (cat, dog or blob; original code-drawn art). Fullness, happiness and energy (0-100) decay linearly with time (4, 3 and 2 points per hour), computed from stored values and timestamps, so nothing ticks.

- Feed, play and rest buttons (edit level) with a 30 minute cooldown each, enforced by the server.
- The pet is fed by the home: `timer.finished` (+happiness, +xp), `todo.changed` kind `done` (+fullness, +xp), `focus.phase` work (+xp).
- Anti-farming: each to-do rewards once per day; timers and focus rounds at most once per 5 minutes.
- XP and levels (50, 150, 300, ... XP), a mood (happy, content, hungry, tired, sad) that changes the face, and a log of the last 20 happenings.
- Detail: stats, log, rename and species (edit).
- A job checks every minute and notifies the household once per day when fullness is below 20.
- No settings.
