# Sudoku (`modules/sudoku`)

Daily sudoku per difficulty, per-user progress, household leaderboard. Scope `user`, `multiInstance: false`, no settings, version 0.1.0.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | manifest, `rollover` job; types `Difficulty`, `Status`, `BoardEntry`, `Snapshot`, `Game`; `DIFFICULTIES` |
| `server/generator.ts` | pure: `seedOf`, `mulberry32`, `generate`, `dailyPuzzle`, `countSolutions(grid, limit, budget)`, `solve`, `isValidSolution`, `CLUE_TARGET`, `toText`/`fromText` |
| `server/index.ts` | migration 1, `setup`, `rollover` job, `onInstanceChange`, routes, in-memory puzzle cache |
| `client/model.ts` | pure: `conflicts`, `peers`, `move`, note bit helpers, `place`, `mmss` |
| `client/Tile.svelte` | status per difficulty + fastest solver |
| `client/Detail.svelte` | the game: grid, keyboard, pad, check, timer, autosave, leaderboard |
| `fixtures/tile.json` | Snapshot fixture |
| `tests/generator.test.ts`, `routes.test.ts`, `client.test.ts`, `server.test.ts` | unit, route, component, contract suites |

## Interfaces

HTTP:
- `GET /game?difficulty` (view, default easy): `Game` `{date, difficulty, givens, values, pencil[81], elapsedSec, solved, solvedSec}`. Grids are 81-char digit strings, 0 empty. No solution.
- `PUT /game` (edit): body `{difficulty, values(81 digits), pencil(81 ints 0-511), elapsedSec 0-86400}`. 422 if a given changed, 409 if already solved. Returns `Game`; pushes snapshots.
- `POST /check` (edit): `{difficulty}` -> `{wrong: number[]}` (indexes of the caller's saved filled cells that differ from the solution).
- `GET /board` (view): `{date, board}`.
Snapshot (per owner instance): `{date, mine: {easy|medium|hard: Status}, board: {..: [{name, seconds, mine}] top 5}}`; no grids.
DB `m_sudoku_games(user_id, date, difficulty, vals, pencil JSON, started_at, updated_at, elapsed_sec, solved_at, solved_sec)` PK (user_id, date, difficulty). No events, no secrets.

## Flow

1. Puzzle for (UTC day, difficulty) comes from `puzzleOf` (cache, rebuilt deterministically after restart; old day dropped).
2. `PUT /game`: validate givens, strip notes from filled cells, clamp elapsed, compare the full grid with the solution; upsert; push all instance snapshots.
3. Client loads `/game` per difficulty, counts seconds locally while visible, saves 700 ms after an edit and every 20 s while running, flushes on destroy and difficulty change.

## Invariants / gotchas

- Day is UTC (`host.now().toISOString().slice(0,10)`), never the user zone.
- Generation: full grid by seeded randomized backtracking, then seeded-order cell removal with uniqueness check (limit 2). Each check has a node budget (5000): out of budget counts as "not unique", keeping the clue. This bounds event-loop blocking (few ms per puzzle); clue count can end a few above target.
- Elapsed: first save may claim 30 s, later saves at most real time since the last save + 3 s, never decreases; clamped, not rejected. Client clock can still be gamed (accepted).
- Solved rows are immutable (409). Leaderboard shows only solved rows; names from `host.users()`.
- `/check` and `PUT` are `edit` level; viewers see a read-only grid.
- Cell buttons use roving tabindex; the keydown handler is on the group container.
- i18n keys `m.sudoku.*` (cell labels have `{row}`, `{col}`, `{value}`, `{notes}`).

## Tests

`pnpm --filter @dash/module-sudoku test`; `pnpm check:module sudoku`. Generator tests assert uniqueness, clue range, determinism, < 1 s.

## Extend here

- New difficulty: add to `Difficulty`/`DIFFICULTIES` (manifest), `CLUE_TARGET`, zod `Diff` enum, labels in Tile/Detail, snapshot builders.
- Hint or undo: client-only in `Detail.svelte`; any hint source must come from a server route that reveals one cell at most.
