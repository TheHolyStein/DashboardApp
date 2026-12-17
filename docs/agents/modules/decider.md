# Decider (`decider`)

Shared decision tools: dice, coin, pick lists, fair rotations. Server-side RNG; the last 10 results live in one module-wide snapshot. Scope `shared`, version 0.1.0, setting `quickList` (list name for the tile button; empty/unknown = first list of any kind), no jobs, no bus/queries.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | manifest; types `DecisionResult`, `ListInfo`, `ListFull`, `Snapshot`; `HISTORY = 10` |
| `server/dice.ts` | pure: `Rng`, `parseDice`, `notationOf`, `rollDice`, `nextTurn` |
| `server/index.ts` | `createServer(rng = cryptoRng)` (default export = real RNG), migration 1, routes |
| `client/ResultView.svelte` | big result + meta (who, when); 500 ms CSS animation only under `prefers-reduced-motion: no-preference` |
| `client/results.ts` | `newest(a, b)`, `breakdown(rolls, modifier)` |
| `client/Tile.svelte`, `Detail.svelte` | tile quick buttons (d6, coin, `quickList` list); detail tools, list editor, history |
| `fixtures/tile.json` | sample `Snapshot` |
| `tests/{dice,routes,client,server}.test.ts` | pure logic, routes with injected RNG, components, contract suite |

## Interfaces

Snapshot (`null` instance, same for everyone): `{ results: DecisionResult[] (newest first, max 10), lists: [{id, kind: 'pick'|'rotation', name, count}] }`. `DecisionResult`: `{id, kind: dice|coin|pick|rotation, label, total, rolls, modifier, coin, text, remaining, size, by, at}` (unused fields `null`).

Routes (all under the module prefix):
- `GET /snapshot`, `GET /lists` (view). `/lists` returns `ListFull[]` with `items` and `used` (rotation members that had a turn this cycle).
- `POST /roll {notation}` edit; bad notation 422. `POST /coin` edit. Both return the `DecisionResult`.
- `POST /lists`, `PUT /lists/:id` (body `{kind, name, items}`; kind cannot change; rotation needs >= 2 unique members), `DELETE /lists/:id` (204), all edit.
- `POST /lists/:id/pick` edit: pick list -> random option; rotation -> next fair turn. 404 for an unknown list.

DB: `m_decider_lists (id, kind, name, items JSON, used JSON, created_at)`, `m_decider_results (seq AUTOINCREMENT, id, kind, label, total, rolls JSON, modifier, coin, text, remaining, size, by_name, at)`; results pruned to the newest 50.

## Flow

1. Route handler computes the outcome with the injected `Rng`, `record()` inserts the row (who = `req.user.name`, at = `host.now()`), prunes, pushes the snapshot (`pusher.push(null, ...)`) and returns the result.
2. Clients show the newest of the pushed head and their own answer (`newest`), so a click shows at once.
3. Detail reloads `GET /lists` when the snapshot head or list set changes.

## Invariants / gotchas

- `carryUsed`: on PUT, staying names keep their turn; with an unchanged member count a renamed member inherits the turn at its position (not for reorders or count changes).
- `nextTurn`: uniform among members not in `used`; an empty pool starts a new cycle (the reset happens on the next turn, so after the last member `remaining` is 0). `used` is filtered to current members on edit.
- Rolls and picks are `edit` because they change shared state; the client shows controls only at `level === 'edit' && isOwner` (the client suite demands `isOwner`).
- Randomness only through `Rng`; tests inject a sequence (values are clamped into range, so a value is the roll itself).
- Column `by_name` (not `by`); the snapshot query aliases it.
- Rows ordered by `seq`, not by id or time (same-millisecond results).
- i18n keys `m.decider.*`; coin faces via literal `heads`/`tails` keys; names, notation and times in `data-user`/`data-value`.

## Tests

`pnpm --filter @dash/module-decider test`; `pnpm check:module decider`. Routes tests build `createServer(rng)` with a deterministic RNG and mock host `now`.

## Extend here

- New tool: add a route in `server/index.ts` calling `record()`, a kind in `ResultKind`, a case in `ResultView.svelte`, tests.
- Dice limits live in `RE`/bounds of `parseDice`.
