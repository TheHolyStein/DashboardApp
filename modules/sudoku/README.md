# Sudoku (`sudoku`)

A daily sudoku in three difficulties (easy about 40 clues, medium about 32, hard about 26). Everyone in the household gets the same puzzle.

- **Puzzle day = UTC date**, not the user's zone, so the household shares one puzzle. The tile turns over at 00:00 UTC.
- The puzzle is generated deterministically from `YYYY-MM-DD:<difficulty>` (seeded PRNG, unique-solution check, bounded search work). The solution never leaves the server.
- Progress (entries, pencil marks, active time) is saved per user. Solving is validated server side on the final grid; a solved puzzle is final.
- `Check` marks wrong filled cells; the answer lists cell positions only.
- Leaderboard: today's fastest solve times per difficulty (names and times only).
- Keys: arrows move, 1-9 enter, Backspace/0 clear, P toggles pencil mode; an on-screen pad serves touch.
- Elapsed time is reported by the client and capped by the server (never decreases, grows at most by the real time since the last save).

No settings. Routes: `GET /game?difficulty`, `PUT /game` (edit), `POST /check` (edit), `GET /board`.
