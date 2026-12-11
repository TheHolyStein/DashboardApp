# github

Repo of the day: one GitHub repository per local date per instance, picked from `api.github.com` search, with README text and history. Shared-scope, multi-instance module.

## Files

Paths relative to `modules/github/`.

| Path | Role |
|---|---|
| `manifest.ts` | Manifest, settings/config zod schemas, `Snapshot`/`ReadmeData`/`HistoryData` types |
| `server/index.ts` | `createServer()`: migration, `pick` job, routes, instance-removal cleanup |
| `server/search.ts` | Pure helpers: query builder, date math, text sanitisers, search parsing, repo choice |
| `client/index.ts` | `defineClient({ manifest, Tile, Detail })` |
| `client/Tile.svelte` | Tile: name, description, stars, language, topics (topics only when `size.h >= 3`) |
| `client/Detail.svelte` | Detail: repo, README text in `<pre>`, history list, "Read later" (edit + owner) |
| `env.d.ts` | `*.svelte` module declaration |
| `package.json` | `@dash/module-github`; deps `@dash/contract`, `@dash/module-kit`, `@dash/ui`, `sharp`, `zod` |
| `tsconfig.json`, `vitest.config.ts` | Extend root base config; `moduleVitestConfig()` from `@dash/module-kit/vitest` |
| `README.md` | Unedited template boilerplate (contains a TODO); not authoritative |
| `fixtures/search.json` | Recorded search response: 3 items (one invalid `full_name`, one with HTML, NUL and extra `html_url`) |
| `fixtures/readme.json` | `{ markdown }` README with HTML, script, image, link, code fence |
| `fixtures/tile.json` | `Snapshot` sample (`acme/hot-cli`, 900 stars, date `2026-11-12`) |
| `tests/` | 3 files: `client.test.ts` (client contract + Detail), `search.test.ts` (buildQuery, pick job, readme), `server.test.ts` (server contract) |

Note: `sharp` is declared in `package.json` but no file in the module imports it.

## Interfaces

**Manifest** (`manifest.ts:default`): `id: 'github'`, `name: 'GitHub'`, `version: '0.1.0'`, `icon: 'github'`, `scope: 'shared'`, `multiInstance: true`, `levels: ['view','edit']`, `subscribes: []`, `publishes: ['item.readLater']`, `outbound: [{ kind: 'host', host: 'api.github.com' }]`, `secrets: [{ name: 'token' }]`.
- `tile`: default `{w:4,h:2}`, min `{w:2,h:2}`, max `{w:8,h:6}`, `staleAfterSec: 7200`.
- `jobs`: `pick`, `intervalSec: 3600`, `mode: 'always'`, `per: 'instance'`.

**Settings** (`settings`, all optional, defaults apply):
| field | type | default | constraints |
|---|---|---|---|
| `languages` | string[] | `[]` (any) | max 5; each `^[A-Za-z0-9][A-Za-z0-9 .+#-]{0,39}$` |
| `topics` | string[] | `[]` | max 5; lowercased; each `^[a-z0-9][a-z0-9-]{0,49}$` |
| `minStars` | int | `50` | 0..1_000_000 |
| `window` | `'week'\|'month'\|'year'` | `'month'` | "Created within" |

**Config**: `{}` (no fields). Secret `token` is optional and only raises the rate limit.

**Snapshot** (`pushed` to tile/detail): `{ fullName, description, stars, language: string|null, topics: string[], url, date }`.

**HTTP routes** (module-relative; all require `instance: 'required'`):
| Method | Path | Level | Returns | Errors |
|---|---|---|---|---|
| GET | `/readme` | view | `ReadmeData` `{ fullName, text }` (plain text) | 404 `not_found` if no row |
| GET | `/history` | view | `HistoryData` `{ items: {date, fullName, url}[] }`, newest first, max 60 | 404 `not_found` if instance missing |
| POST | `/later` | edit | `{ ok: true }` | 404 if no row; 403 for view level |

**Bus events**
- Published: `item.readLater` payload `{ title: fullName, url, source: 'GitHub', userId: req.user.id }` (from `POST /later`).
- Subscribed: none.

**DB** (migration `id: 1`):
- `m_github_seen(instance_id TEXT, shown_on TEXT, full_name TEXT, snapshot TEXT /*JSON Snapshot*/, readme TEXT /*plain text*/, PRIMARY KEY (instance_id, shown_on))`
- index `m_github_seen_name (instance_id, full_name)`

**Jobs**: `pick` every 3600 s, per instance.

**Lifecycle**: `onInstanceChange('removed')` → `pusher.forget(id)` and `DELETE FROM m_github_seen WHERE instance_id = ?`.

**Secrets**: `token` (read via `host.secrets.get('token')`).

**Client exports**: `default` = `defineClient({ manifest, Tile, Detail })`. Tile props: `data, size, t, locale, stale`. Detail props: `data, level, isOwner, api, t, locale, close`. Detail calls `api.get('/readme')`, `api.get('/history')`, `api.post('/later', {})`.

**i18n keys** (fallback text): `m.github.empty` "No repository yet", `m.github.stars` "stars", `m.github.detail` "Repository of the day", `m.github.open` "Open on GitHub", `m.github.later` "Read later", `m.github.saved` "Saved for later", `m.github.failed` "Could not load or save.", `m.github.readme` "README", `m.github.history` "Earlier picks", `m.github.close` "Close".

**Outbound HTTP** (via `host.http.fetch`):
- `GET https://api.github.com/search/repositories?q=...&sort=stars&order=desc&per_page=30`
- `GET https://api.github.com/repos/{fullName}/readme` with `as: 'text'`, `maxBytes: 1_000_000`, Accept `application/vnd.github.raw+json`.
- Headers: `Accept`, `X-GitHub-Api-Version: 2022-11-28`, `User-Agent: dash-github-module`, `Authorization: Bearer <token>` only if the secret is set.

## Flow

`pick` job (`server/index.ts:jobs.pick`):
1. Return if no instance.
2. `today = localDate(...)`: owner's `timeZone` from `host.users()` via `Intl.DateTimeFormat('en-CA')`; fallback UTC; `host.now()` is the clock.
3. `latest()` row exists → `pushRow` it immediately (re-push).
4. If `latest.shown_on === today` → return (one pick per local date).
5. `settingsOf(instance)` (safeParse, fallback defaults) → `buildQuery(settings, today)`.
6. Search request. 403/429 → throw `DashError('upstream', 'GitHub rate limit reached')` (previous row stays shown; tile goes stale). Other non-200 → `DashError('upstream', 'GitHub answered N')`.
7. `seen` = full_names with `shown_on >= today - 60 days`.
8. `parseSearch(data, today)` → valid entries sorted by stars desc; `chooseRepo` = first not in `seen`. None → return (keep current).
9. README fetch; failure is logged (`host.log.warn`) and `readme = ''`. Abort re-throws.
10. Transaction: `INSERT OR REPLACE` row; `DELETE` rows with `shown_on < today - 400 days`.
11. `pushRow` → `pusher.push(instanceId, snapshot)` (pusher only sends on change).

`GET /history` → `SELECT ... ORDER BY shown_on DESC LIMIT 60`, maps `url` from stored snapshot.

`POST /later` → latest row → publish `item.readLater`.

## Invariants / gotchas

- Snapshot `url` is rebuilt as `https://github.com/${full_name}`; never use the remote `html_url`.
- `full_name` must match `FULL_NAME_RE` (`^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$`); invalid items are dropped silently.
- Description: `plainText(..., 300)`: strips tags, script/style blocks, `<>`, control and bidi characters; collapses whitespace; code-point-safe slice. Language max 40. Topics filtered by regex, max 10.
- README: `readmeToText` (in `server/search.ts`) removes HTML comments, scripts, tags, fenced-code markers, images, link URLs (keeps link text), heading/quote/emphasis marks; bounded to 1500 code points. Stored as plain text. Client must render it as text (`<pre>` text node). Do not switch to `{@html}`.
- Token: only in the `Authorization` header to `api.github.com`; never stored in snapshot, rows, logs or responses. Tests assert this.
- Shared scope: `GET /readme` and `/history` are `view` level, so anyone who can view a shared page can read the owner's picks and README text. Keep the snapshot to public repo data only.
- "Read later" button renders only when `level === 'edit' && isOwner`; it carries `data-edit`. Server still enforces `edit` on `/later`.
- Day boundary uses the owner's time zone, not server UTC. `shiftDate` and `calendarBack` do pure UTC date arithmetic (no `Date.now()`); `calendarBack` clamps to the month's last day.
- Query `created:>` date = start of window: week = today-7d; month/year = calendar-back, clamped. `qualifier()` quotes values with spaces or symbols and strips `"`.
- Rate limit keeps the previous row as the tile content; it does not write a row. The job failure marks the tile stale (`staleAfterSec: 7200`).
- A "no new repo" result writes nothing; the tile keeps the previous pick. Stored latest row is not today, so the next hourly run searches again.
- Dedup window is 60 days (`SEEN_DAYS`); a repo becomes eligible again after 60 days. Retention is 400 days (`KEEP_DAYS`).
- Search is capped at `per_page=30`; `chooseRepo` picks the highest-starred unseen one.
- `DashError` from `host.http` passes through `fetchUp`; other transport errors become `DashError('upstream', 'GitHub request failed')`.
- `abortable(signal, ...)` wraps every await on host calls; keep it when adding awaits.
- Constants live in `server/index.ts` (`API`, `KEEP_DAYS`, `HISTORY_ROWS`) and `server/search.ts` (`SEEN_DAYS`, `MAX_DESCRIPTION`, `MAX_README`, `FULL_NAME_RE`).

## Tests

Run: `pnpm --filter @dash/module-github test` (Vitest, `vitest run`). Typecheck: `pnpm --filter @dash/module-github typecheck`.

| File | Kind | Covers |
|---|---|---|
| `tests/client.test.ts` | client contract (`runClientContractSuite(client, { moduleDir, tileFixture: 'tile' })`) + Detail via `mount` | README shown as text, no `<img>`; `data-edit` button posts `/later` |
| `tests/server.test.ts` | server contract (`runServerContractSuite`) | `happyHttp` responds with `search` and `readme` fixtures |
| `tests/search.test.ts` | unit + job + routes | `buildQuery` combos; pick pushes top valid repo with own URL; one pick per date; 60-day dedupe; 403 keeps previous snapshot; token only when set; `readmeToText`; `/readme`, `/history`, `/later` (403 on view) |

Helpers used: `createMockHostWithSetup(server, { now })`, `host.respond(urlOrRegex, { status?, data })`, `host.requests`, `host.pushed`, `host.published`, `host.setInstances`, `host.setNow`, `host.advance`, `host.secrets.set`, `createMockRouter(server, host).call(method, path, { level, instance })`, `loadFixture(moduleDir, name)`, `identityT` from `@dash/ui`.

Time is fixed: `NOW = 2026-11-12T10:00:00Z`. Fixtures are under `fixtures/`; no live network.

## Extend here

- **New setting**: add field with `.meta({ label })` in `manifest.ts:settings`; read it in `buildQuery` (`server/search.ts`) or `settingsOf`; add a case in `search.test.ts` `buildQuery` test; if shown in UI, add a `t('m.github.*')` key.
- **New filter qualifier**: extend `buildQuery`; validate values in the zod schema (`language`/`topic` pattern); add test expectations.
- **New snapshot field**: add to `Snapshot` type (`manifest.ts`), set it in `parseSearch` (`server/search.ts`), sanitise it with `plainText`, update `fixtures/tile.json` and the `pushed` expectation in `search.test.ts`.
- **New route**: `routes(r, host)` in `server/index.ts` with explicit `level` and `instance`; mirror it in the Interfaces table; test via `createMockRouter` in `tests/search.test.ts`; if the client calls it, update `client/Detail.svelte`.
- **New outbound call**: add an entry to `manifest.outbound` (host only) and call through `fetchUp(host, signal, url, opts)`; add a `host.respond` in tests. Never fetch from the browser.
- **New bus event**: add to `manifest.publishes`, publish via `host.bus.publish`, assert in `search.test.ts`.
- **Change refresh cadence**: `manifest.jobs[0].intervalSec` and the one-per-date guard in `jobs.pick`.
