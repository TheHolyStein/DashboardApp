# Briefing (`modules/briefing`)

Tile summing up the user's day (greeting, next event countdown, due todos, weather hint, pins, alerts); detail pane shows agenda today/tomorrow. No network; only consumes events of other modules; any source may be missing.

## Files

| Path (rel. to `modules/briefing/`) | Role |
|---|---|
| `manifest.ts` | id, tile sizes, job, subscribes, settings (empty), snapshot/detail/agenda types |
| `server/index.ts` | `createBriefingServer()`: setup, job, event handlers, instance hooks, `GET /day`; default export |
| `server/compose.ts` | pure `compose`, `composeDay`, `localDate`, `nextDate`, `WEATHER_MAX_AGE_MS` |
| `server/state.ts` | `UserState`/`WeatherState`/`SystemState` types, bounds, `with*` updaters, `prune`, `ownPart` |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | tile component (read-only, opens detail via shell) |
| `client/Detail.svelte` | detail pane; loads `/day` for owner only |
| `client/format.ts` | formatters, `hintText`, `alertText`, `countdown`, `greetingText`, `levelText`, `alertKey` |
| `fixtures/tile.json` | sample `Snapshot` for client contract suite (`tileFixture: 'tile'`) |
| `env.d.ts` | `*.svelte` module declaration |
| `README.md` | module readme (settings, events, limits) |
| `tsconfig.json`, `vitest.config.ts`, `package.json` | build/test config; `vitest.config.ts` = `moduleVitestConfig()` |
| `tests/` | 3 files: `compose.test.ts` (pure), `server.test.ts` (contract suite + handlers), `client.test.ts` (contract suite + components) |

## Interfaces

**Manifest** (`manifest.ts`): `id: 'briefing'`, `scope: 'user'`, `multiInstance: false`, `levels: ['view']`, `publishes: []`, `outbound: []`, `config: z.object({})`, `settings: z.object({})`. Tile `default {w:6,h:2}`, `min {w:3,h:1}`, `max {w:12,h:4}`.

**Queries**: `dated.items` (todos, meals, extra events).

**Subscribes**: `calendar.day.summary`, `calendar.event.upcoming`, `query.changed`, `weather.updated`, `pin.request`, `notification.created`, `net.connectivity.changed`, `nas.health.changed`.

**Jobs**: `compose` every 60 s, `mode: 'whenViewed'`, `per: 'module'`; calls `publishAll(host, signal)`.

**HTTP**: `GET /day` level `view` → `DayDetail` (`{epoch, rev, date, today: AgendaEvent[], tomorrow: AgendaEvent[], todos: {due, overdue}, meals, alerts}`). Answers for `req.user.id` only.

**Event handler scope** (`server/index.ts` `on`):

| Event | Reads from payload | Who is updated |
|---|---|---|
| `calendar.day.summary` | `userId`, `date`, `events[]` | `userId` (`withCalendar`) |
| `calendar.event.upcoming` | `userIds`, `title`, `start` | each (`withUpcoming`, needs `nowMs`) |
| `query.changed` | `name` (only `dated.items`) | every owner (`publishAll`, which asks the query again) |
| `pin.request` | `userIds`, `sourceKey`, `title`, `date` | each (`withPin`, needs `today`) |
| `notification.created` | `userId`, `id`, `level`, `title`, `createdAt` | `userId` (`withAlert`); `level === 'info'` ignored |
| `weather.updated` | `condition`, `tempC`, `nextPrecip{at,mm}`, `pollenMax` | global `weather` (+ `at` = now) |
| `net.connectivity.changed` | `online`, `since` | global `system.netOffline` |
| `nas.health.changed` | `status`, `detail` | global `system.nas` (`status !== 'ok'`; detail `cut`) |

**Instance hook**: `onInstanceChange(kind, instance)`: `removed` → `pusher.forget`, delete user state + rev if no other instance of owner; otherwise `refreshUser`.

**Store keys** (`host.store`): `u:<userId>` (`UserState` own part: `calendar`, `upcoming`, `todo`, `pins`, `alerts`); `rev:<userId>` (number); `g` (`GlobalState`: `weather`, `system`). Setup deletes `u:`/`rev:` keys for users without instance.

**Snapshot pushed** (`Snapshot` = `Briefing & {epoch, rev}`): `greeting` (`morning|day|evening|night`), `date` (YYYY-MM-DD local), `next` (`{title,start,minutesUntil}|null`), `eventsToday`, `todos {due[{title,by?}], overdue}`, `meals[{title,by?}]`, `weatherHint` (`{key, vars}|null`; keys `storm|rainAt|frost|hot|pollenHigh|dry`), `pins[{key,title}]`, `alerts[{level,title,kind?,vars?}]`.

**Settings**: none. **Secrets**: none. **DB tables**: none (host.store only).

**Client exports**: `Tile` (props `TileProps<Snapshot,Settings>`: `data,size,t,locale,timeZone`), `Detail` (`DetailProps`: `data,isOwner,api,t,locale,timeZone,close`).

**i18n keys** (fallback in brackets): `m.briefing.` + `greeting.{morning|day|evening|night}`, `now`, `inMin.{one|other}`, `inHour.{one|other}`, `inDay.{one|other}`, `hint.{storm|rainAt|frost|hot|pollenHigh|dry}`, `by`, `meals.{one|other}`, `mealsHeading`, `alert.netOffline`, `alert.nasFailed[.detail]`, `alert.nasDegraded[.detail]`, `critical`, `warning`, `nothingNext`, `events.{one|other}`, `todos[.overdue]`, `waiting`, `loadFailed`, `allDay`, `alerts`, `today`, `tomorrow`, `noEvents`, `todosHeading`, `overdue`, `noTodos`, `pins`, `close`.

## Flow

1. Event arrives → handler in `on` → `updateUser` / `updateUsers` / `updateGlobal`.
2. `updateUser`: `locked(userId)` → `hasInstance`? else return (nothing stored) → `tzOf` (`host.users()`, default `UTC`) → `prune(loadOwn)` → `change(own, localDate, nowMs)` → `store.set(u:<id>, ownPart(...))` → `publish`.
3. `updateGlobal`: `locked('g')` → `store.set('g', change(...))` → `publishAll` → for each owner `refreshUser`.
4. `refreshUser`: `locked(userId)` → `prune`; store only if pruned differs → `publish`.
5. `publish`: load own + global, ask `datedFor(user)` (`dated.items` as that user; never stored; overdue todos from the last 30 days, max 300 items, last complete answer reused for 5 min on failure), merge `{...prune(own), ...global, dated}` → `compose(full, now, tz)` → `json = [rest without next, next{title,start}, composeDay]` → if `json` differs from `seen` → `rev++`, `seen` updated, `raised=true` → build `Snapshot {epoch, rev, ...briefing}` → `pusher.push(instanceId, snapshot)` for each instance → if raised `persistRev`.
6. Job `compose` (60 s, whenViewed): `publishAll` → `refreshUser` per owner → usually no rev change, only `minutesUntil` moves (pushed, rev unchanged).
7. `GET /day`: read `rev` before first await → load own + global + `datedFor` → `composeDay` → return `{epoch, rev, ...}`.
8. Client Tile: `$effect.pre` accepts snapshot if same epoch with `rev >=` shown, or new epoch. Countdown re-renders every 30 s from local `now`.
9. Client Detail: when `isOwner`, `api.get('/day')` on open and on each `data.epoch/rev` change; `applyDay` keeps newest. Non-owner (shared page): no fetch, shows snapshot `next` as the agenda fallback.

## Invariants / gotchas

- All read-modify-write and publish per user go through `locked(key)` queue; `locked` tail swallows errors so one failing handler does not block the queue.
- `publish` is synchronous after its awaits (compose + rev bump + push) so snapshots are never out of order.
- Rev rule: rev rises only when the JSON of `[briefing minus next, next{title,start}, composeDay]` changes. `minutesUntil` must NOT be in the comparison (client derives countdown from `start`). Adding a new field to the briefing or `composeDay` output that changes often will flood pushes.
- `seen` is in-memory: after restart the first publish always bumps rev (from persisted `rev:` value). `epoch = newId(host.now())` per boot; clients accept lower rev when epoch differs.
- `persistRev` only runs when rev raised; failures are logged, not thrown.
- Events for users without a briefing instance: no state stored (`updateUser` returns early before writing).
- `publish` returns early when user has no instance; `removed` instance deletes state only when no other instance of that owner remains.
- `weather.updated` is household-wide (no user in payload) → every owner republished via `publishAll`.
- `WEATHER_MAX_AGE_MS` = 6 h: older weather gives `weatherHint: null` (deliberate). Rain only within 12 h (`RAIN_WINDOW_MS`) and only if in future. Priority: storm > rainAt > frost (`tempC <= 0`) > hot (`tempC >= 30`) > pollenHigh (`>= 4`) > dry. Frost/hot use current `tempC` (no daily min/max).
- Bounds (`state.ts`): `MAX_ALERTS=5`, `MAX_PINS=20`, `MAX_EVENTS=50`, `MAX_DUE=50`, `MAX_TITLE=200` (`cut`). Alerts: `ALERT_WINDOW_MS` = 24 h; only warn/critical stored; same `id` replaces; newest first.
- Pins: same `sourceKey` replaces; dates `< today` rejected; `dateOnly` accepts `YYYY-MM-DD` or date-time prefix; sorted by date, soonest kept.
- Upcoming: keeps soonest future event; started events never replace; `prune` drops it once started.
- Calendar summary: last one only; it contributes only to its own `date` (`agendaOf`, which also adds `event` items from `dated.items`); `prune` deletes past-dated ones. Todos (`todosOf`) and meals (`mealsOf`) come only from `dated.items`.
- `nextEvent` = soonest of today's non-all-day agenda and `upcoming`, strictly in future; `minutesUntil = ceil(ms/60000)`.
- Time: all "today" comes from `localDate(now, tz)` with `Intl.DateTimeFormat` (en-CA, `hourCycle h23`); unknown zone → UTC. `compose` is pure: takes `now` (from `host.now()`), never `Date.now()`. Greeting bands: 5–10 morning, 11–16 day, 17–21 evening, else night.
- `nextDate` uses UTC noon to avoid DST drift.
- Client `format.ts` formats dates with `timeZone: 'UTC'` for local date strings (no zone) and instants with the user's `timeZone`; formatter cache is per (locale, options).
- Household alerts (`netOffline`, `nasDegraded`, `nasFailed`) are sent as `kind` + `vars.detail`, not as text; client translates via `alertText`. Notification titles shown as sent.
- Alerts ordering/dedupe: key `level|kind|title`; critical rank first.
- Reading state of notifications not considered: all warn/critical of last 24 h show.
- Tile: nothing interactive; `size.h < 2` hides extras and alerts. Detail: `isOwner` gate on `/day` fetch (route answers for viewer, so shared pages must not call it).
- Client `Detail` uses `{#each ... (event.uid + event.start)}` and pins/alerts keyed by `key`/`alertKey` because titles may repeat.

## Tests

- Run: `pnpm --filter @dash/module-briefing test` (vitest); typecheck: `pnpm --filter @dash/module-briefing typecheck`.
- `tests/compose.test.ts`: pure `compose`/`localDate`; zone `Europe/Berlin`, `NOW = 2026-11-12T07:30Z`; sections, weather priority, greeting bands, other-day summaries, alert cap.
- `tests/server.test.ts`: `runServerContractSuite(server, { moduleDir })` plus handler tests using `createMockHostWithSetup` (users u1 Berlin, u2 UTC, u3 no instance; instances i1→u1, i2→u2) and `createMockRouter`. Helpers in file: `setup()`, `send(name, payload)`, `pushedTo(id)`, `last(id)`, `compose()`. Covers bounds, dedupe, rev/no-push rules, concurrency, `/day` ownership.
- `tests/client.test.ts`: `runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })`; `loadFixture<Snapshot>(moduleDir,'tile')`; `@testing-library/svelte`; `identityT` from `@dash/ui`; `tileProps()`/`detailProps()` factories; `apiGet` mock. Covers tile sizes, stale-rev ignore, locale/TZ, duplicate keys, shared page no `/day` fetch, rejected fetch.
- `fixtures/tile.json`: sample snapshot (`epoch: boot-1`, `rev: 3`, date `2026-11-12`).
- Time is fixed through `START`/`NOW` constants and `host.now()`; no network.

## Extend here

- **New event source feeding briefing**: add name to `manifest.ts` `subscribes` (typed via `@dash/contract` event map), add `on['<event>']` in `server/index.ts` using `updateUser`/`updateUsers`/`updateGlobal`, add a `with*` updater in `server/state.ts` (bound it with a `MAX_*` const, `cut` titles), wire `prune` if it expires, add to `compose`/`composeDay` in `server/compose.ts` if it shows. Test in `tests/server.test.ts` (handler) and `tests/compose.test.ts` (pure). Update `README.md` events table.
- **New section in the tile**: extend `Briefing` type in `manifest.ts`, produce it in `compose`, render in `client/Tile.svelte` (inside `roomy` block if it is secondary); add strings `m.briefing.*` with English fallback; test in `tests/client.test.ts` and extend `fixtures/tile.json`.
- **New weather hint**: add key to `WeatherHint['key']` in `manifest.ts`, branch in `weatherHint()` (`server/compose.ts`) at the right priority, add `case` in `hintText()` (`client/format.ts`), test in `tests/compose.test.ts` "weather hint priority".
- **New alert kind**: add to `HouseholdAlertKind`, emit from `alertsOf()` (`compose.ts`), add `case` in `alertText()` (`client/format.ts`).
- **Changing what forces a push**: edit the `json` comparison in `publish` (`server/index.ts`); keep `minutesUntil` out.
- **Changing bounds**: `MAX_*` constants in `server/state.ts`; `tests/server.test.ts` "bounds and ordering" uses them.
