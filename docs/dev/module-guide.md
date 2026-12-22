# Module guide

How to add a module (a tile with an optional detail view, server jobs and routes) to the dashboard. The exact types
are in [contract.md](contract.md) (generated); this guide is the workflow and the rules. A module is a self-contained
folder `modules/<id>/`; there is no runtime install, a new module ships with the code.

## Rules that bind every module

- Import only `@dash/contract`, `@dash/module-kit`, `@dash/ui` and your own files. Never another module or `apps/*`
  (lint enforces it, test files included). Test helpers come from `@dash/module-kit/testing`, `/client`, never from the
  root entry in production code.
- Id matches `/^[a-z][a-z0-9-]{1,31}$/`; tables are prefixed `m_<id with - as _>_`; the folder name equals the id.
- All outbound HTTP goes through `host.http.fetch`, and only to hosts listed in `manifest.outbound`. The browser never
  calls an external service. Secrets only through `host.secrets` (declare names in `manifest.secrets`), never in
  settings, snapshots, logs or responses.
- Every route declares a level (`view` or `edit`); the server enforces it. Hiding a button is not protection.
- Time comes from `host.now()` on the server (lint bans `Date.now()` and `new Date()` there). Format on the client with
  `Intl` and the `locale` and `timeZone` props, never the browser default.
- Every visible word goes through `t('m.<id>.<key>', 'English fallback')` and has a German entry in
  `apps/web/src/lib/locales/de.ts` (`pnpm check` fails without it). Formatted numbers, times and dates are
  data: wrap them in `<span data-value>`. User-written text (titles, notes, feed headlines) goes in `<span data-user>`.
- Controls that change something carry `data-edit` and are not rendered when `level === 'view'` or `!isOwner`.
- Sanitise any HTML from feeds or APIs on the server before storing it; images are fetched, re-encoded and served by
  the server.
- Styling uses only `--db-*` tokens and `@dash/ui` primitives (`Button`, `Field`, `Chart`, ...). No fixed colours,
  fonts or pixel widths; the tile must work at its `tile.min` size.

## Anatomy

```
modules/<id>/
  package.json        @dash/module-<id>
  manifest.ts         defineManifest({...}); also export Snapshot/Settings types
  server/index.ts     defineServer({ manifest, migrations, setup, jobs, routes, on })
  client/index.ts     defineClient({ manifest, Tile, Detail, Settings? })
  client/Tile.svelte  essentials, readable at tile.min
  client/Detail.svelte  the rest (opened when the tile is activated)
  fixtures/           tile.json (+ detail.json, recorded upstream responses; tests never touch the network)
  tests/              server.test.ts, client.test.ts (contract suites), routes.test.ts (your logic)
  README.md
```

Data flow: a job or route calls `host.push(instanceId | null, snapshot)`; the server stores it and streams it over SSE
to everyone who may view the tile. The tile receives it as `data`; the detail view fetches bigger things through
routes at `/api/m/<id>/...` (`api.get/post` in the client). Keep a snapshot under 20 KB (hard cap 256 KB).

Other modules are reached only through typed queries (`host.query`, `ModuleServer.answer`; declare them in
`manifest.queries` / `provides`) and typed bus events (`host.bus.publish`, `server.on`; declare them in
`manifest.publishes` / `subscribes`). A missing query or event is a contract change (see
`docs/agents/recipes.md`).

## Hello module: 15 minutes

Prerequisites: Node 24, pnpm, a checkout with `pnpm install` done. Everything below was run end to end on a fresh clone.

**1. Scaffold (1 min).**

```sh
pnpm new:module hello
pnpm install            # links the new workspace package; this changes pnpm-lock.yaml (commit it)
```

`pnpm install --frozen-lockfile` (and CI mode, `CI=true`) refuses at this point because the lockfile has to change;
use plain `pnpm install` locally. The scaffold is a working module: a table, `GET/POST/DELETE /items`, a tile and a
detail view, with passing tests.

**2. Run its tests (1 min).**

```sh
pnpm --filter @dash/module-hello test        # server and client contract suites + route tests
pnpm --filter @dash/module-hello typecheck
```

The contract suites check the manifest, that every route has a level, that a viewer cannot call edit routes, that
migrations touch only `m_hello_*`, that all text goes through `t()`, tiles render at min and max size, in stale and
empty states. Read their failures, they say what to fix.

**3. Add a route, test first (4 min).** In `modules/hello/tests/routes.test.ts` add a case inside the existing
`describe`:

```ts
it('greets the caller by name', async () => {
  const { router } = await setup();
  const res = await router.call('GET', '/greeting', { level: 'view' });
  expect(res.status).toBe(200);
  expect((res.body as { text: string }).text).toMatch(/^Hello, .+!$/);
});
```

Run the tests, watch it fail with 404, then add to `routes(r, host)` in `server/index.ts`:

```ts
r.get('/greeting', { level: 'view' }, (req) => ({ text: `Hello, ${req.user.name}!`, at: host.now().toISOString() }));
```

The tests pass. `router.call` takes `{ level, body, query, instance, user }`; `createMockHostWithSetup` gives
you a real in-memory database with your migrations applied, `host.pushed` (every snapshot pushed) and `host.respond(...)`
for upstream HTTP.

**4. Make the tile yours (3 min).** Edit `manifest.ts` (`description`, `icon` from the theme icon keys, `tile` sizes)
and `client/Tile.svelte`. Keep `t()` and `data-value`. Update `fixtures/tile.json` if you change the snapshot shape: the
client suite renders the tile from it. For periodic data add a job:

```ts
// manifest.ts
jobs: [{ name: 'refresh', intervalSec: 900, mode: 'whenViewed', per: 'module' }],
outbound: [{ kind: 'host', host: 'api.example.com' }],

// server/index.ts (import abortable from '@dash/module-kit'; DashError from '@dash/contract')
jobs: {
  refresh: async ({ host, signal }) => {
    let res;
    try {
      res = await abortable(signal, host.http.fetch<{ n: number }>('https://api.example.com/x', { ttlSec: 600 }));
    } catch (err) {
      if (signal.aborted) throw err;
      throw new DashError('upstream', 'api.example.com is not answering'); // keeps the last good snapshot
    }
    pusherOf().push(null, { value: res.data.n, label: 'API' });
  },
},

// tests/server.test.ts: tell the contract suite what a good answer looks like
happyHttp: (host) => host.respond('api.example.com', { data: { n: 7 } }),
```

`whenViewed` jobs run only while somebody has the tile open; `always` jobs run in the background. The contract suite
("job survives bad upstream") makes every fetch fail and requires that a job which fails throws `DashError('upstream', ...)`,
not a raw error, and publishes no event; the last good snapshot stays. Without `happyHttp` the suite cannot prove the happy
path. Test mappers with a recorded fixture in `fixtures/`.

**5. Lint and registry (1 min).**

```sh
pnpm exec eslint modules/hello
pnpm gen                # regenerates the module registries (also runs before dev, lint, test, build)
```

**6. See it live (4 min).**

```sh
DASH_PASSWORD='correct-horse-battery' pnpm dev:admin --name Admin   # once; creates ./.data and an admin
pnpm dev                                                          # server on 127.0.0.1:8787, Vite on :5173
```

Open `http://localhost:5173`, sign in, enter edit mode and add the Hello tile from the catalog. Without a
browser: log in with `curl -c jar -H 'content-type: application/json' -d '{"name":"Admin","password":"..."}'
localhost:8787/api/auth/login`, then `curl -b jar localhost:8787/api/m/hello/greeting` returns
`{"text":"Hello, Admin!",...}`. Check day and night mode, the minimum tile size, phone width, and a user with only the
`view` grant.

For a module you keep, add `docs/agents/modules/<id>.md` and the German strings first (`pnpm check` requires both), then
run `pnpm check` (lint, typecheck, all tests) before pushing. To remove the experiment delete `modules/hello` and run
`pnpm install` and `pnpm gen`.

## Conventions worth knowing

- `newId(host.now())` (module-kit) for ids; order by `created_at`, not by id.
- `createSnapshotPusher(host)` in `setup`: pushes only when the JSON changed. Keep per-host state (pusher, caches) in
  the closure created in `setup`, never at module scope; build snapshot objects with a stable key order.
- Migrations: ids ascend from 1, never edit a shipped one; a table and its index belong in one migration.
- Instance-scoped routes use `instance: 'required'`; the id comes from the `x-dash-instance` header and the server
  checks the caller may see that page. Never take an instance id from the query or body.
- A rejected promise in a Svelte event handler is not caught by a boundary: `try/catch` around `await api...`.
- On a shared page `isOwner` is false: show the owner's snapshot read-only and call no caller-scoped routes. Put only
  what the owner is willing to show every viewer in a snapshot.
- `per: 'module'` jobs get `instance: null`; wrap awaited host calls in `abortable(signal, ...)`.
- Notifications: `host.notify({ level, title, titleKey: 'm.<id>.notify.x', dedupeKey })`; title stays the English text.
- Charts: `<Chart>` from `@dash/ui`; never import uPlot. Chunk budget: under 60 KB gzip per module (charts excluded).
- Per-module tests beyond the suites: one mapper test per fixture, one happy and one failure test per route, one test
  per event published or handled, the "needs setup" tile state (`{ needsSetup: true }` snapshot when required config is
  missing).

## Where to look next

- [contract.md](contract.md): every manifest field, host service, route option and event.
- `docs/agents/packages.md` and `docs/agents/modules/<id>.md`: compact notes on the kit and on existing modules (the
  `clock` and `todo` modules are good models).
- `docs/contract-changes/`: what changed in each contract version.
