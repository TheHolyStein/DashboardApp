# Scoreboard (`modules/scoreboard`)

Shared game-night scores plus tally counters. Module id `scoreboard`, version 0.1.0, scope `shared`, `multiInstance: false`, no settings/jobs/events. One module-wide snapshot (`push(null, ...)`).

## Files

| Path | Role |
|---|---|
| `manifest.ts` | manifest, limits (`MIN/MAX_PLAYERS`, `MAX_SCORE`), wire types `WireGame`, `State`, `Snapshot`, `Stats`, `Settings` |
| `server/index.ts` | migration 1 (games, rounds, tallies), routes, `snapshotOf`, `stateOf`, `commit` (push + answer) |
| `server/logic.ts` | pure: `playerKey`, `totalsOf`, `leadersOf`, `ranked`, `statsOf` |
| `client/Tile.svelte` | snapshot only: active totals with leader, else last winner; counters |
| `client/Detail.svelte` | loads `GET /state`, reloads when the pushed snapshot changes; history, stats, tallies; `serial` mutations |
| `client/NewGame.svelte` | start form (datalist of recent names, household checkboxes, guests) |
| `client/ActiveGame.svelte` | totals, rounds table, score grid (one input per player), edit/delete round, finish/abandon |
| `client/model.ts` | `parseScore` |
| `fixtures/tile.json` | snapshot fixture |
| `tests/{logic,routes,client,server}.test.ts` | pure logic, routes via mock router, components + client suite, server suite |

## Interfaces

Routes (all return the whole `State` unless noted): `GET /state` (view); edit: `POST /games {name, rule, players[{userId}|{name}]}` (409 if one runs), `POST /games/:id/rounds {scores}`, `PUT /games/:id/rounds/:roundId`, `DELETE /games/:id/rounds/:roundId`, `POST /games/:id/finish` (needs a round), `POST /games/:id/abandon`, `POST /tallies {name}`, `POST /tallies/:id/adjust {delta: 1|-1}`, `POST /tallies/:id/reset`, `DELETE /tallies/:id` (204).

Tables: `m_scoreboard_games` (players/winners JSON), `m_scoreboard_rounds` (`seq`, scores JSON by player key), `m_scoreboard_tallies`.

## Flow
Mutation -> SQLite write -> `commit()` pushes the snapshot (pusher dedupes) and returns fresh `State`. Finish stores the leaders at that moment as `winners` (ties: all). Stats are computed from finished games on each `/state`.

## Invariants / gotchas
- Player key: `u:<userId>` (household, name taken from `host.users()` at start) or `g:<lowercased guest>`; unique per game; scores must name exactly the game's players (422).
- Scores are integers within +-1,000,000; empty input counts 0 in the client.
- Stats count finished games only (abandoned ignored); per-game grouping is case-insensitive.
- `state` is a Svelte store-syntax trap: the Detail variable is `board`.
- UserChip initials are wrapped in `data-user` (client suite flags bare text).

## Tests
`pnpm --filter @dash/module-scoreboard test`; `pnpm check:module scoreboard`.

## Extend here
Delete a history game, per-player score charts, multiple concurrent games (needs a game picker and snapshot list).
