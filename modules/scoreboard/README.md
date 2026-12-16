# Scoreboard (`scoreboard`)

Shared game-night scores. Start a game (name with recent names offered, 2 to 12 players from household members and guest names, highest or lowest score wins), enter one score per player per round (whole numbers, negatives allowed), watch running totals with the leader marked, edit or delete a round, finish (tied winners all win) or abandon. All-time wins and games played per player, overall and per game name. Tally counters (+1, -1, reset, delete) for quick counts.

- Tile: the running game's totals (best first) or the last winner, plus a few counters.
- Detail: start form, score grid, history, statistics, counters. Edit controls need level `edit`.
- Everything is shared household data (scope `shared`, no settings). One game can run at a time.
- Data: tables `m_scoreboard_games`, `m_scoreboard_rounds`, `m_scoreboard_tallies`. No jobs, events or outbound hosts.
- Run tests: `pnpm --filter @dash/module-scoreboard test`.
