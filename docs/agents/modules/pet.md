# Pet (`modules/pet`)

Shared household pet. Module id `pet`, version 0.1.0, scope `shared`, `multiInstance: false`. Stats decay by formula from stored values; nothing ticks.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | id, tile sizes, job, `subscribes`, `Snapshot`/`LogEntry` types |
| `pet.ts` | pure rules shared by server and client: `decay`, `applyEffect`, `EFFECTS`, `levelOf`, `xpForLevel`, `moodOf`, `cooldownLeft`, constants |
| `server/index.ts` | migration 1, `setup`, `hungry` job, event handlers, `onInstanceChange`, routes; `exclusive()` chain |
| `client/Care.svelte` | art + 3 bars + action buttons (shared by Tile and Detail); decays locally from the snapshot |
| `client/PetArt.svelte` | SVG per species, face per mood, bob animation off under reduced motion |
| `client/view.ts` | `statsNow`, `moodNow`, `waitMinutes`, label maps, `logText` |
| `client/clock.svelte.ts` | `useClock(clock?)`: 30 s reactive now (epoch ms) |
| `client/Tile.svelte`, `client/Detail.svelte` | tile; detail with xp, log, rename/species form |
| `fixtures/tile.json` | sample `Snapshot` |
| `tests/` | `pet.test.ts` (pure), `routes.test.ts`, `client.test.ts`, `server.test.ts` (contract suite) |

## Interfaces

- Snapshot (pushed to `null` and every instance): `{ name, species, bornAt, stats{hunger,happiness,energy}, at, xp, cooldowns{feed,play,rest: ISO|null}, log[{id,at,kind,who|null}] }`. `stats` are the values at `at`; clients apply `decay` for the elapsed time.
- Routes: `GET /state` (view, settled snapshot), `POST /action` (edit, `{type: feed|play|rest}`, 409 during cooldown), `PATCH /pet` (edit, `{name?, species?}`, at least one).
- Subscribes: `timer.finished`, `todo.changed` (only `done`), `focus.phase` (only `work`). Publishes none.
- Job `hungry` every 60 s: first run pushes the snapshot (setup must not push: the stream connects after all setups); then notify (warn, `m.pet.notify.hungry`) once per UTC day when fullness < 20.
- DB: `m_pet_log (id, at, kind, who)`, trimmed to the last 20. Store key `pet` holds the state (name, species, bornAt, stats, at, xp, cooldowns, notifiedDay).

## Reward limits

Anti-farming (`gate` in `server/index.ts`, state `rewards`): a todo id earns once per UTC day (list reset each day, capped at `MAX_REWARDED_TODOS` = 200; beyond that no reward); `timer.finished` and `focus.phase` work each earn at most once per `REWARD_GAP_MS` = 5 min. Ignored events change and log nothing. Manual actions are limited by cooldowns only.

## Flow

1. Any change: `exclusive` -> load (creates "Pip", blob, 80/80/80 on first use) -> `settle` (decay to `host.now()`) -> apply `EFFECTS[kind]` -> save, log, push.
2. Manual action checks `cooldowns[type]` before changing anything; sets it to now + 30 min.
3. Client: `Care` recomputes stats/mood every 30 s from `at`; button disabled while cooldown remains.

## Invariants / gotchas

- Edit controls need `level === 'edit' && isOwner` (contract suite requires it even for shared scope).
- Rename does not settle stats (only name/species change); the log orders by `at DESC, rowid DESC`.
- Event-sourced log entries have `who: null`. Manual ones store the user's display name at that time.
- Notification dedupe: `notifiedDay` in state plus `dedupeKey pet-hungry:<day>`.
- i18n keys `m.pet.*` use literal maps in `client/view.ts`.

## Tests

`pnpm --filter @dash/module-pet test`; `pnpm check:module pet`. Routes tests use `createMockHostWithSetup(server, { now })`, `host.advance`, `server.on![name]`, `server.jobs!['hungry']`.

## Extend here

- New effect or event: add to `LogKind`/`EFFECTS` in `pet.ts`, subscribe in manifest, handler in `server/index.ts`, label in `logText`, tests.
- New species: `SPECIES`, zod enums in server, art branch in `PetArt.svelte`, label in Detail.
