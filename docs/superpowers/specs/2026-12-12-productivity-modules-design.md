# Productivity, practical and fun modules: design

Date: 2026-12-12. Branch `feature/productivity-modules` (from `master` 0179c93).

## Intent

The owner asked for "a customizable Pomodoro timer module and 20 more modules that could boost productivity, be practical, or fun". The dashboard runs on a home server for a household reached from phones and PCs, so every module should be useful at a glance from a tile, work for several household members, and respect the platform rules in `CLAUDE.md`.

## Goals

- One richly customizable Pomodoro module (`pomodoro`) plus 20 new modules, each a complete module: manifest, server (migrations, routes, jobs, snapshots), Tile + Detail (and a Page where noted), tests (server + client contract suites, route tests), fixtures, README, agent doc, German strings.
- Integrate with what exists through the existing contract only: bus events (`focus.phase`, `timer.finished`, `todo.changed`, `todo.create.request`, `countdown.request`) and the `dated.items` query, so due dates show up in the calendar and briefing.

## Non-goals / anti-goals

- No contract or module-kit change, no new bus events or queries, no new npm dependencies (everything is small and written in-house).
- No external services except two read-only lookups through `host.http` with fixtures (`reading`: Open Library, `trivia`: Open Trivia DB), both optional to the module's core use.
- No copies of specific existing games (sudoku is a public-domain puzzle form; the pet is an original design with code-drawn SVG art).
- A module that leaks one user's private data (journal, water, timetrack...) into another user's snapshot is a failure even if it works.

## Approaches considered

1. **Extend `focus` into the customizable Pomodoro.** Keeps one timer, keeps existing data. But it would rewrite a module with live data and its docs/tests, and the owner asked for a module.
2. **New `pomodoro` module, built on the proven `focus` design (chosen).** Server-owned state, `epoch`/`rev` client acceptance, catch-up ticks; adds presets, labels, goals, sounds and stats. `focus` stays as the simple timer; retiring it later is a separate decision.
3. **Client-only timer.** Simplest, but phones and the PC would disagree and no notification fires when the tab is closed. Rejected.

For the other 20: one self-contained module each (rejected: a few "mega modules" that bundle several tools, because tiles, grants and settings are per module in this platform).

## Build method (orchestrator's call)

- The orchestrator scaffolds all 21 modules (`pnpm new:module`), installs once and commits, so no agent touches the lockfile.
- One implementer subagent per module (Sonnet), in waves, all in this worktree; each owns `modules/<id>/**` and `docs/agents/modules/<id>.md` only and commits path-scoped.
- German strings: each agent writes `<job tmp>/de/<id>.json`; the orchestrator merges them into `apps/web/src/lib/locales/de.ts` and adds the README rows (shared files).
- Review per wave by a reviewer subagent; full `pnpm check`, `pnpm build`, fresh-clone CI repro and e2e at the end.

## Module catalog

Scope `user` = each user has their own data; `shared` = one household data set (who did what is recorded). All modules: tile + detail; edit controls only at `edit` level (`data-edit`); all text via `t()`; times from `host.now()`, stored UTC, displayed in the viewer's zone.

### 1. `pomodoro` (productivity, user)
Customizable Pomodoro, server-owned state per user (copy the `focus` machine/rev/epoch pattern, extend it).
- **Presets**: named profiles per user (e.g. "Deep work 50/10", "Classic 25/5"): work, short break, long break minutes, long break every N rounds, auto-start breaks, auto-start work, daily goal in rounds. CRUD; one active preset; switching only while idle.
- **Labels**: optional task label per round (free text, recent labels offered).
- **Sounds**: end chime chosen per user (none / bell / soft / digital), volume; synthesized client-side with Web Audio, no audio files, played only by an open tab in the foreground. Optional ticking during work (off by default).
- **Stats**: rounds today vs goal, current streak of days meeting the goal, focus minutes per day (14 days, chart), minutes per label (7 days).
- **Events/notify**: publishes `focus.phase` and `timer.finished`; notifies the owner when a phase ends (not on skip).
- Tile: ring, time left, phase, rounds/goal, start/pause. Detail: full controls, preset picker + editor, label input, stats.

### 2. `kanban` (productivity, shared, page)
Boards with columns (default To do / Doing / Done, editable, optional WIP limit) and cards (title, notes, assignee, due date, colour). Move cards left/right and up/down with buttons (keyboard), archive done cards. Provides `dated.items` for cards with a due date. Tile: counts per column + my cards. Full page = the board.

### 3. `goals` (productivity, user with optional shared goals)
Goals with a numeric target and unit, a deadline, progress entries (amount + note). Shows percent, expected-by-today pace and "ahead/behind by N". Milestones (sub-targets). Tile: top goals as progress bars.

### 4. `timetrack` (productivity, user)
Projects (name, colour, archived). One running timer per user (start/stop/switch), manual entries, edit/delete entries. Totals today / this week per project, 14-day stacked chart, CSV export route (`BinaryResponse` text/csv). Tile: running timer + today's total.

### 5. `journal` (productivity, user, private)
One entry per local day: mood 1-5, energy 1-5, three gratitude lines, free text, prompt of the day (bundled list, picked deterministically by date). 30-day mood chart, writing streak. Snapshots only ever go to the owner's instances; a shared page shows nothing private.

### 6. `matrix` (productivity, user or shared per instance)
Eisenhower matrix: items in 4 quadrants (do / schedule / delegate / drop), move between quadrants, complete, delete, "send to todo list" (publishes `todo.create.request`). Tile: 2x2 grid with counts and top item per quadrant.

### 7. `reading` (productivity, user)
Books: title, author, pages, current page, status (want / reading / finished / abandoned), rating, dates. Log reading sessions (pages); yearly book goal; pages per day chart. Optional ISBN lookup through Open Library (`openlibrary.org`, fixtures in tests) to fill title/author/pages. Tile: current book with progress.

### 8. `breathe` (productivity/wellbeing, user)
Guided breathing patterns (box 4-4-4-4, 4-7-8, calm 5-5, custom), animated circle (reduced motion: text-only count), session length, session log + streak. Optional "take a break" reminder notification every N minutes within the user's set hours (job). Subscribes to `focus.phase`: when a break starts, the tile offers a breathing session.

### 9. `bills` (practical, shared)
Recurring bills and subscriptions: name, amount (integer cents) and currency, cadence (weekly / monthly / quarterly / yearly), next due date, category, autopay flag, notes. Mark paid (advances next due, keeps history). Monthly-normalized total and per-category totals. Reminder notification N days before due (daily job). Provides `dated.items`.

### 10. `plants` (practical, shared)
Plants with location, water every N days, fertilize every M days, last watered/fertilized, notes. "Watered" / "Fertilized" buttons (records who), overdue first, daily reminder notification, provides `dated.items`. Tile: what needs water today.

### 11. `maintenance` (practical, shared)
Home and car maintenance tasks (smoke detector test, filter change, tyre change, boiler service): interval in days or months, last done, history log with note and optional cost, due-soon list, reminders, provides `dated.items`.

### 12. `meters` (practical, shared)
Utility meters (electricity, gas, water, heat, custom; unit; optional price per unit and monthly base fee). Readings with date; consumption per day/month computed (interpolated between readings), chart, projected yearly consumption and cost, monthly "time to read the meters" reminder. Rejects readings lower than the previous one unless marked as meter replacement.

### 13. `expenses` (practical, shared)
Household expense splitting: expense (description, amount in cents, payer, participants, split equally or by shares, date). Balances per user, "settle up" suggestions with the fewest transfers, record settlements. Tile: my balance.

### 14. `water` (practical/wellbeing, user)
Hydration: daily goal (ml), quick-add buttons (customizable sizes), undo last, today's progress ring, 7-day chart, streak. Optional reminder notification within waking hours when behind pace (job).

### 15. `checklists` (practical, shared)
Reusable checklist templates (packing for a trip, leaving the house, weekly cleaning): template items with optional sections. Start a run from a template, tick items (records who), finish or reset; history of runs. Tile: active run progress or template launcher.

### 16. `decider` (fun, shared)
Decision tools: dice (`2d6+1` notation, up to 20 dice), coin flip, pick from saved lists ("dinner ideas"), fair rotation lists ("who takes out the bins": never repeats until everyone had a turn). Server-side randomness (`crypto.randomInt`), results in the shared snapshot so everyone sees the same result; last 10 results. Rolling animation honours reduced motion.

### 17. `sudoku` (fun, user progress + household leaderboard)
Daily puzzle per difficulty generated deterministically from the date (seeded RNG, unique-solution check), progress saved server-side per user (values + pencil marks), conflict highlighting, check, timer, today's household leaderboard (solve times). Solutions validated server-side; the solution is never sent to the client.

### 18. `scoreboard` (fun, shared)
Game nights: start a game (name, players from household users or guest names), add round scores, totals with leader, finish (winner = highest or lowest score wins setting). All-time wins per player and per game. Simple tally counter mode.

### 19. `polls` (fun/practical, shared)
Household polls: question, 2-10 options, single or multiple choice, optional close time, anonymous or named votes, allow adding options. Results bars, notify household on a new poll (excluding the creator). Tile: open polls I have not voted in.

### 20. `pet` (fun, shared)
A household virtual pet (original, code-drawn SVG: cat, dog or blob; moods). Stats hunger, happiness, energy decay with time (computed from timestamps; job only for notifications). Productivity feeds it: `timer.finished` (+happiness), `todo.changed` with `kind: done` (+food), `focus.phase` work (+xp); manual feed / play / rest with cooldowns. XP and levels, name editable. Notify when very hungry (deduped).

### 21. `trivia` (fun, shared question + per-user answers)
Question of the day from Open Trivia DB (`opentdb.com`, fixtures in tests; configurable category and difficulty; falls back to a small bundled question set when the fetch fails). Each user answers once per day; answers hidden until you answered; household scoreboard and streaks. HTML entities decoded to plain text; never rendered as HTML.

## Left to the builders

Exact tables, route shapes, snapshot shapes, tile layouts, setting names and defaults, within this catalog and the platform rules. Each builder records its choices in the module README and `docs/agents/modules/<id>.md`.
