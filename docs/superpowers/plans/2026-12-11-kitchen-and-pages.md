# Kitchen, Full Pages and Module Queries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Full-page Calendar/Recipes/Basket reached from the top bar, a typed cross-module query API, todo daily lists with sub-bullets, a recipes module with URL import and meal planning, and a basket module that replaces todo's shopping list.

**Architecture:** Contract gains a query catalog (`dated.items`, `shopping.needs`) answered in-process by provider modules on behalf of a user, plus a `page` manifest entry rendered by the shell at `?p=<moduleId>`. New modules `recipes` and `basket` own their data; calendar and basket read others only through `host.query`. Shared visuals live in `@dash/ui`, shared food parsing in `@dash/module-kit`.

**Tech Stack:** Node 24, TypeScript strict, Fastify, SQLite, Svelte 5, zod, Vitest, Playwright; new dep `htmlparser2` (MIT) in `modules/recipes`.

**Spec:** `docs/superpowers/specs/2026-12-11-kitchen-and-pages-design.md` (read it, including "Calls made after the builder check").

## Global Constraints

- All constraints in `CLAUDE.md` apply verbatim (Node 24, `strict`, `noUncheckedIndexedAccess`, ESM, import boundaries, `127.0.0.1`, `host.http` only, no remote code, route levels, `host.secrets`, server-side sanitising, `host.now()`, Vitest without network, budgets, a11y ≥ 4.5:1 + reduced motion, `t(key, fallback)`, licences per `docs/security/licences.md`).
- Module ids `recipes`, `basket`; tables `m_recipes_*`, `m_basket_*`.
- Work on branch `feature/kitchen` in `.claude/worktrees/dashboard-build`. Commit path-scoped (`git commit -- <paths>`). Shared files (contract, module-kit, root package.json, lockfile) change only in Tasks 1, 3, 6, 8 (orchestrator tasks), never inside a module task.
- Touch targets 44 px on touch/narrow (existing rule); no hover-only actions.
- Per-provider query timeout 2000 ms; recipe fetch cap 3 MB, timeout 15 s.
- Verify each task with its package tests, then `pnpm check` before the final task.

## Review Focus

1. **Messy recipe pages** (several JSON-LD blocks, `@graph`, `@type` as array `["Recipe","NewsArticle"]`, nested `HowToSection`, HTML entities and tags inside strings, invalid JSON in one block) → import still returns a usable draft, never a 500. Test in Task 10.
2. **One provider throws or hangs** → calendar/basket still show the other providers' items and list the failing module in `failed`. Test in Task 2.
3. **Two household members tick the same basket row at once** → one state row, both clients see it ticked, no duplicate. Test in Task 12.
4. **User time zone vs UTC** → a meal planned for local Monday (user in `Asia/Kolkata`) appears on Monday in calendar and in "this week" of the basket. Tests in Tasks 9 and 12.
5. **Unquantified ingredients and scaling** ("salt to taste", "1 ½ cups", "2–3 cloves") → `null` qty stays `null` when scaled and is never summed into a number; ranges scale both ends. Test in Task 6.

---

### Task 1: Contract: queries, pages, new events

**Files:**
- Create: `packages/contract/src/queries.ts`
- Modify: `packages/contract/src/manifest.ts`, `server.ts`, `host.ts`, `client.ts`, `events.ts`, `index.ts`
- Test: `packages/contract/test/queries.test.ts`, extend `packages/contract/test/manifest.test.ts`

**Interfaces (Produces):**
```ts
// queries.ts
export const DatedItem = z.object({ id: z.string(), kind: z.string(), title: z.string(),
  start: z.string(), end: z.string().nullable(), allDay: z.boolean(),
  icon: z.string().nullable(), color: z.string().nullable(), done: z.boolean().nullable(),
  createdBy: z.string().nullable(), creatorLabel: z.string().nullable(),
  href: z.string(), toggleUrl: z.string().nullable() });
export const ShoppingNeed = z.object({ key: z.string(), name: z.string(),
  qty: z.number().nullable(), qtyMax: z.number().nullable(), unit: z.string().nullable(),
  category: z.string().nullable(), groupId: z.string(), groupTitle: z.string(),
  groupDate: z.string(), createdBy: z.string().nullable() });
const Range = z.object({ from: z.string(), to: z.string() });   // UTC ISO, half-open
export const queries = {
  'dated.items':    { args: Range, result: DatedItem },
  'shopping.needs': { args: Range, result: ShoppingNeed },
} as const;
export type QueryName = keyof typeof queries;
export type QueryArgs<Q extends QueryName> = z.infer<(typeof queries)[Q]['args']>;
export type QueryResult<Q extends QueryName> = z.infer<(typeof queries)[Q]['result']>;
export interface QueryCtx { userId: string; now: Date }
export interface QueryAnswer<Q extends QueryName> { items: Array<QueryResult<Q> & { source: string }>; failed: string[] }
```
- `ModuleManifest` gains `provides?: ReadonlyArray<QueryName>`, `queries?: ReadonlyArray<QueryName>`, `page?: { order: number; title: string; icon: string }` (title key is `module.<id>.page`), `defaultLevel?: 'view' | 'edit'` (grant for members without a stored row).
- `ModuleServer.answer?: { [Q in QueryName]?: (ctx: QueryCtx, args: QueryArgs<Q>, host: HostServices) => Promise<QueryResult<Q>[]> }`.
- `HostServices.query<Q extends QueryName>(name: Q, args: QueryArgs<Q>, opts: { as: string }): Promise<QueryAnswer<Q>>`.
- `HostServices.users()` unchanged (already returns `{id,name,...}`).
- `client.ts`: `PageProps<D>` = `{ data: D | null; updatedAt; stale; level; api; t; locale; timeZone; params: Record<string,string>; navigate(params: Record<string,string>): void; users: ReadonlyArray<{ id: string; name: string }>; me: string; call(method: 'GET'|'POST'|'PATCH'|'DELETE', path: string, body?: unknown): Promise<unknown> }` (`call` only accepts paths starting `/api/m/`, adds the CSRF header; the target module's route enforces its own level); `ModuleClient.page?: Component<PageProps<any>>`.
- `events.ts`: `TodoList` gains `'day'`; new events `'query.changed': { name: QueryName enum, source: string }`, `'basket.add.request': { sourceKey: string, name: string, qty: number|null, unit: string|null, note: string|null, createdBy: string|null }`, `'basket.remove.request': { sourceKey: string }`.

- [ ] **Step 1: Failing tests**: `queries.test.ts`: `DatedItem.parse` accepts a full item and rejects missing `href`; `queries['shopping.needs'].args` rejects `{from:1}`. `manifest.test.ts`: `validateManifest` reports `unknown query "x.y"` for `provides:['x.y']` and for `queries:['x.y']`; reports `page.order must be an integer` for `order: 1.5`; accepts a manifest with `page`, `provides`, `queries`, `defaultLevel:'edit'`; reports `defaultLevel "edit" not in levels` when `levels:['view']`.
- [ ] **Step 2:** `pnpm --filter @dash/contract test` → FAIL (missing exports).
- [ ] **Step 3:** Implement as above; `validateManifest` mirrors the event-name loop (`Object.hasOwn(queries, name)`).
- [ ] **Step 4:** `pnpm --filter @dash/contract test && pnpm typecheck` → PASS (typecheck may flag `MockHost`/core host missing `query`: add a stub `query` that throws `not implemented` in `apps/server/src/core/modules/host.ts` and `packages/module-kit/src/mock-host.ts`; Tasks 2/3 replace them).
- [ ] **Step 5:** Commit `feat(contract): module queries, pages, basket events, day list`.

### Task 2: Core: query broker, default grants, household users, page snapshots

**Files:**
- Create: `apps/server/src/core/modules/query.ts`, `apps/server/test/core/query.test.ts`
- Modify: `apps/server/src/core/modules/host.ts` (`createHost`), `apps/server/src/core/compose.ts` (create broker, register providers after load), `apps/server/src/auth/grants.ts` (`resolve`), `apps/server/src/auth/plugin.ts` (new route), stream code for module-level snapshots if missing
- Test: `apps/server/test/core/query.test.ts`, `apps/server/test/auth/grants.test.ts`, `apps/server/test/auth/users.test.ts`

**Interfaces:**
- Consumes: Task 1 types; `Grants.levelFor(userId, moduleId)`.
- Produces: `createQueryBroker(deps: { grants: Pick<Grants,'levelFor'>; now(): Date; timeoutMs?: number; log }): QueryBroker` with `register(mod: ModuleServer, host: HostServices): void` and `ask<Q>(caller: string, name: Q, args, as: string): Promise<QueryAnswer<Q>>`. `GET /api/users` → `[{ id, name }]` for any signed-in user.

- [ ] **Step 1: Failing tests** (`query.test.ts`, fake modules `a`,`b`,`c` providing `dated.items`, caller `cal` declaring `queries`):
  - `merges items from all providers and tags source`: `items.map(i=>i.source).sort()` equals `['a','b']`.
  - `drops providers the user has no grant for`: `levelFor('u2','b') === 'none'` → no `b` items, `failed` empty.
  - `a throwing provider lands in failed`: `a` throws → `failed` equals `['a']`, `b` items present.
  - `a hanging provider times out`: `c` never resolves, `timeoutMs: 50` → `failed` contains `'c'` within 200 ms.
  - `invalid result items are dropped and the provider is failed`: provider returns `{id:1}` → `failed:['a']`.
  - `undeclared caller is refused`: caller without `queries:['dated.items']` → rejects `{ code: 'forbidden' }`.
  - `args are validated`: `{from:5}` → rejects `{ code: 'invalid' }`.
  - grants: `member without row gets manifest defaultLevel`: manifest `defaultLevel:'edit'`, no row → `'edit'`; any stored row (including a revoked/none level) wins over `defaultLevel`.
  - users: `GET /api/users` as member returns `[{id,name}]` only (no `role`, `handle`); unauthenticated → 401.
- [ ] **Step 2:** `pnpm --filter @dash/server test -- query grants users` → FAIL.
- [ ] **Step 3:** Implement broker (`Promise.allSettled` + per-provider `AbortSignal.timeout`-style race; validate each item with the result schema; caller check uses caller manifest `queries`; provider set = loaded modules whose manifest `provides` includes name and `answer[name]` exists). `createHost` gets `query: (n,a,o)=>broker.ask(moduleId,n,a,o.as)`. Grants: in `resolve`, when no row and `mod.defaultLevel` set, return it (capped by `mod.levels`). Users route via `secured()` pattern. Check that `host.push(null, data)` reaches clients subscribed without an instance (stream); if not, add a module-level channel (`/api/stream` subscribe key `m:<moduleId>`), test `stream.test.ts` "module-level push reaches page subscribers with a grant".
- [ ] **Step 4:** Tests PASS; `pnpm --filter @dash/server test` all green.
- [ ] **Step 5:** Commit `feat(server): query broker, default grants, household users`.

### Task 3: module-kit: mock queries and suite case

**Files:** Modify `packages/module-kit/src/mock-host.ts`, `suite-server.ts`; Test `packages/module-kit/test/query.test.ts`

**Interfaces:** `createMockHost(manifest, opts: { now?; dataDir?; providers?: Partial<Record<QueryName, (args, as) => Promise<unknown[]>>> })`; `MockHost.queried: Array<{ name, args, as }>`. Server suite adds case `"answers validate against the query result schema"` (for each `provides` name: call `server.answer[name]({userId:'u1',now}, {from,to of fixture week}, host)`, parse every item) and `"answers do not leak another user's private items"` (only when the module exposes `privateFixture?(host): Promise<void>` in suite options: `ServerSuiteOptions.queryPrivacy?: { seed(host): Promise<void>; owner: string; other: string }`, assert no item ids from the seed are returned to `other`).

- [ ] Step 1 failing tests: mock `query` returns provider items with `source: 'mock'`; records `queried`; suite fails on a fake module returning `{id:1}`.
- [ ] Step 2 run `pnpm --filter @dash/module-kit test` → FAIL. Step 3 implement. Step 4 PASS. Step 5 commit `feat(module-kit): mock queries and query suite cases`.

### Task 4: Shell: full pages, top-bar buttons, phone tab bar

**Files:**
- Create: `apps/web/src/lib/page.svelte.ts`, `apps/web/src/shell/PageHost.svelte`, `apps/web/src/shell/PageButtons.svelte`, `apps/web/src/shell/TabBar.svelte`, `apps/web/src/lib/users.svelte.ts`
- Modify: `apps/web/src/shell/Shell.svelte`, `TopBar.svelte`, `tools/gen-registry.ts` (expose `page` component presence)
- Test: `apps/web/test/shell/page.test.ts`, `apps/web/test/shell/tabbar.test.ts`

**Interfaces:**
- Consumes: `ModuleClient.page`, `PageProps`, `GET /api/users`, existing `createDetail` pattern (`lib/detail.svelte.ts`).
- Produces: URL `?p=<moduleId>&pp.<k>=<v>`; `createPage({history,location,window})` with `current: { moduleId, params } | null`, `open(id, params?)`, `navigate(params)`, `close()`; back button returns to the dashboard. `users` store: `users.list` loaded once per session.

- [ ] **Step 1: Failing tests:** `page.test.ts`: `open('calendar',{view:'week'})` pushes `?p=calendar&pp.view=week`; popstate restores `current`; unknown module id → `current` null and dashboard shown; `call('POST','/api/x')` rejects (path must start `/api/m/`), `call('POST','/api/m/todo/items/1/toggle')` sends the CSRF header; `PageHost` renders the module's `page` with `params.view === 'week'` and `users` from the store. `tabbar.test.ts`: at width 400 with 6 page modules, renders 4 tabs + "More" (`t('shell.more','More')`) whose menu lists the other 2; at width 1200 no tab bar, `PageButtons` in topbar ordered by `page.order`, active one has `aria-current="page"`; modules without grant (not in `/pages` module list) get no button.
- [ ] **Step 2:** `pnpm --filter @dash/web test -- page tabbar` → FAIL.
- [ ] **Step 3:** Implement. Narrow breakpoint = existing shell breakpoint token. Page modules come from the enabled-module list the shell already loads, filtered by `clientModules[id].page`. Dashboard page tabs move into the topbar menu below the breakpoint. Page data: subscribe to module-level snapshot (Task 2 channel).
- [ ] **Step 4:** PASS; `pnpm --filter @dash/web test` all green.
- [ ] **Step 5:** Commit `feat(web): full module pages, topbar page buttons, phone tab bar`.

### Task 5: UI kit components

**Files:** Create in `packages/ui/src/`: `ChecklistRow.svelte`, `TagChip.svelte`, `TagPicker.svelte`, `RangePicker.svelte`, `range.ts`, `UserChip.svelte`, `user-color.ts`, `CalendarItem.svelte`; modify `index.ts`. Tests `packages/ui/test/{checklist,tags,range,userchip,calitem}.test.ts`.

**Interfaces (Produces):**
- `ChecklistRow` props `{ checked: boolean; label: string; meta?: string; disabled?: boolean; progress?: { done: number; total: number }; ontoggle(): void; onopen?(): void; children?: Snippet }`. Checkbox is a real `<input type=checkbox>` with label; row click (outside the box) calls `onopen`.
- `TagChip { name; color; selected?; onclick? }`; `TagPicker { tags: Tag[]; selected: string[]; mode: 'pick'|'filter'; oncreate?(name): void; onchange(ids: string[]): void }`, `type Tag = { id: string; name: string; color: string }`.
- `range.ts`: `type RangePreset = 'today'|'thisWeek'|'nextWeek'|'thisMonth'|'custom'`; `resolveRange(preset, now: Date, timeZone: string, weekStart: 0|1, custom?: {from: string; to: string}): { from: string; to: string; fromDate: string; toDate: string }` (UTC ISO half-open + local `YYYY-MM-DD` inclusive). `RangePicker { value: RangePreset; custom?; onchange(preset, custom?) }`.
- `user-color.ts`: `userColor(id: string): string` deterministic from a fixed palette that meets 4.5:1 with white text; `initials(name: string): string`.
- `UserChip { id: string | null; name: string; size?: 'sm'|'md' }` (title attr + visually hidden name).
- `CalendarItem { title; kind; icon?; color?; done?: boolean|null; user?: {id: string|null; name: string}; compact?: boolean; ontoggle?(); onopen?() }`.

- [ ] Step 1 failing tests: `ChecklistRow` Space on box calls `ontoggle` once, click on label area calls `onopen` not `ontoggle`, `progress` renders `2/5`; `resolveRange('thisWeek', 2026-12-16T20:00Z, 'Asia/Kolkata', 1)` → `fromDate '2026-12-14'`, `toDate '2026-12-20'`, `from '2026-12-13T18:30:00.000Z'`; `resolveRange('today', 2026-12-13T19:00Z, 'Asia/Kolkata', 1).fromDate === '2026-12-14'`; `initials('Anna Maria') === 'AM'`; every palette colour contrast vs `#fff` ≥ 4.5; `TagPicker` filter mode toggles ids and `oncreate` fires on Enter with new name; `CalendarItem` with `done:true` has `data-done` and strike class.
- [ ] Step 2 `pnpm --filter @dash/ui test` → FAIL. Step 3 implement (theme tokens only, no raw colours except the user palette). Step 4 PASS. Step 5 commit `feat(ui): checklist row, tags, range picker, user chip, calendar item`.

### Task 6: module-kit food helpers + scaffold recipes/basket + deps

**Files:** Create `packages/module-kit/src/food/{units.ts,parse.ts,category.ts,merge.ts,index.ts}` (export `@dash/module-kit/food`), tests `packages/module-kit/test/food.test.ts`; run `pnpm new:module recipes`, `pnpm new:module basket`; add `htmlparser2` to `modules/recipes/package.json`; `pnpm install`; commit lockfile.

**Interfaces (Produces):**
- `type Unit = 'g'|'kg'|'ml'|'l'|'tsp'|'tbsp'|'cup'|'piece'|'pinch'|'can'|'clove'|'bunch'`.
- `normalizeUnit(s: string): Unit | null` (EN+DE aliases: gram/grams/gr, Kilogramm, millilitre/milliliter, Liter/litre, teaspoon/TL, tablespoon/EL, cups, Stück/Stk/pcs, Prise, Dose/tin, Zehe/cloves, Bund).
- `parseIngredient(line: string): { qty: number|null; qtyMax: number|null; unit: Unit|null; name: string; note: string|null; raw: string }` (unicode fractions ½ ¼ ¾ ⅓ ⅔, `1/2`, `1 ½`, `1,5`, ranges `2-3`/`2–3`/`2 to 3`; note = text after first comma or in parentheses).
- `scale(qty: number|null, factor: number): number|null` (null stays null; round to 2 decimals).
- `normalizeName(name: string): string` (lower-case, trim, collapse spaces, plural table EN/DE: tomatoes→tomato, eggs→egg, Zwiebeln→zwiebel, Eier→ei, Kartoffeln→kartoffel).
- `guessCategory(name: string): 'produce'|'dairy'|'meat'|'bakery'|'pantry'|'frozen'|'spices'|'drinks'|'other'`.
- `mergeNeeds<T extends { name: string; qty: number|null; qtyMax: number|null; unit: Unit|null }>(rows: T[]): Array<{ key: string; name: string; qty: number|null; qtyMax: number|null; unit: Unit|null; parts: T[] }>` — key `normalizeName|unitFamily`; converts g↔kg, ml↔l to the larger unit when total ≥ 1000 base; null qty rows merge into a group with `qty:null` only if all are null, else listed as a separate entry.

- [ ] Step 1 failing tests (`food.test.ts`): `parseIngredient('200 g Mehl')` → `{qty:200, unit:'g', name:'Mehl'}`; `'1 ½ cups milk'` → `{qty:1.5, unit:'cup', name:'milk'}`; `'2–3 cloves garlic, minced'` → `{qty:2, qtyMax:3, unit:'clove', name:'garlic', note:'minced'}`; `'Salt to taste'` → `{qty:null, unit:null, name:'Salt to taste'}`; `'2 EL Olivenöl'` → `unit:'tbsp'`; `scale(null,2) === null`; `scale(1.5, 4/3) === 2`; `mergeNeeds([{name:'Flour',qty:600,unit:'g'},{name:'flour',qty:500,unit:'g'}])` → one row `{qty:1.1, unit:'kg'}`; `mergeNeeds` of `'Salt' null` and `'salt' 5 g` → two rows; `guessCategory('Tomaten') === 'produce'`, `('milk') === 'dairy'`.
- [ ] Step 2 `pnpm --filter @dash/module-kit test -- food` → FAIL. Step 3 implement; then scaffold both modules (`pnpm new:module recipes|basket`), set manifests: recipes `scope:'shared'`, `levels:['view','edit']`, `defaultLevel:'edit'`, `page:{order:20,title:'Recipes',icon:'recipe'}`, `provides:['dated.items','shopping.needs']`, `publishes:['query.changed']`, `outbound:[{kind:'publicUrl'}]`; basket `scope:'shared'`, `defaultLevel:'edit'`, `page:{order:30,title:'Basket',icon:'basket'}`, `queries:['shopping.needs']`, `subscribes:['query.changed','basket.add.request','basket.remove.request']`. Add icon keys `recipe`, `basket` if missing (module-provided svg icons). `pnpm install && pnpm gen`.
- [ ] Step 4 `pnpm --filter @dash/module-kit test && pnpm --filter @dash/module-recipes test && pnpm --filter @dash/module-basket test` → PASS (scaffold tests). `pnpm -r licenses list --prod | grep -i htmlparser2` shows MIT.
- [ ] Step 5 commit `feat(module-kit): food helpers; scaffold recipes and basket` (includes lockfile).

### Task 7: Basket server

**Files:** `modules/basket/server/{index.ts,migrations.ts,items.ts,needs.ts,snapshot.ts}`, tests `modules/basket/tests/{items,needs,requests,server}.test.ts`

**Interfaces:**
- Tables: `m_basket_items(id TEXT PK, name, qty REAL NULL, unit NULL, category, note NULL, source_key TEXT UNIQUE NULL, created_by NULL, created_at, done INT, done_at NULL, done_by NULL, deleted INT)`, `m_basket_state(key TEXT PK, done INT, done_by, done_at)`, `m_basket_off(group_id TEXT PK)`, `m_basket_trip(id INT PK CHECK(id=1), preset TEXT, from_date NULL, to_date NULL, started_at)`.
- Routes (`/api/m/basket`): `GET /view?tz=` (view) → `BasketView`; `POST /items {name,qty?,unit?,note?}` (edit); `PATCH /items/:id {done?|name?|qty?|unit?|category?}` (edit); `DELETE /items/:id` (edit); `POST /needs/:key/toggle {done:boolean}` (edit); `POST /groups/:id/toggle {on:boolean}` (edit); `PUT /trip {preset, from?, to?}` (edit, clears state+off); `POST /trip/new` (edit, clears state, off, done manual items).
- `type BasketView = { trip: { preset; fromDate; toDate }; groups: Array<{ id; title; date; on: boolean; createdBy: string|null; needs: Need[] }>; rows: Array<{ key; name; qty; qtyMax; unit; category; done: boolean; doneBy: string|null; sources: Array<{ groupId; title }>; createdBy: string[]; manualId: string|null }>; failed: string[] }`; rows = `mergeNeeds` over needs of `on` groups + undone/done manual items; done = all part keys ticked (toggle on a merged row ticks all its part keys).
- Handlers: `basket.add.request` → upsert by `source_key` (idempotent), `guessCategory`; `basket.remove.request` → soft delete by `source_key`; `query.changed{name:'shopping.needs'}` → push fresh snapshot (module-level, `host.push(null, …)` per current trip with household tz from first admin user's `timeZone`; per-user tz is applied in `GET /view`).
- Stale state: on `GET /view`, delete `m_basket_state` keys not present in current needs (spec call 5).

- [ ] Step 1 failing tests: `requests.test.ts`: same `basket.add.request` twice → one item; remove → item gone from view. `needs.test.ts` (mock providers): two groups with `Flour 600 g`/`flour 500 g` → one row `1.1 kg` with two sources; group off → row `500 g`; toggling the merged row sets both keys done; ticking key `p1:i1` then provider drops it → state row deleted on next view; `PUT /trip` clears ticks; `provider failure` → `failed:['recipes']`, manual items still listed. `items.test.ts`: `concurrent toggles` — two `POST /needs/k/toggle {done:true}` in parallel → one state row, view shows done (Review Focus 3); member without grant → 403 on every route (router does it; assert once). `server.test.ts`: `runServerContractSuite`.
- [ ] Step 2 `pnpm --filter @dash/module-basket test` → FAIL. Step 3 implement. Step 4 PASS. Step 5 commit `feat(basket): server, needs merge, trip state, requests`.

### Task 8: Todo: day list, sub-bullets, dated items, shopping hand-over

**Files:** `modules/todo/server/{migrations.ts,items.ts,index.ts,requests.ts,snapshot.ts,dated.ts}`, `modules/todo/manifest.ts`, `modules/todo/client/{Detail.svelte,ItemRow.svelte,ItemEditor.svelte,Tile.svelte,model.ts}`, `modules/calendar/server/commands/shopping.ts` (+ its test), tests `modules/todo/tests/{dated,subitems,handover}.test.ts`

**Interfaces:**
- Migration 2: `ALTER TABLE m_todo_items ADD COLUMN parent_id TEXT NULL REFERENCES m_todo_items(id)`; index on `parent_id`.
- Migration hook (one-time, in `setup`, guarded by `host.store` key `handover.shopping.v1`): for each non-deleted, not-done `list='shopping'` row publish `basket.add.request{sourceKey:'todo:'+id, name:title, qty, unit:null, note, createdBy:owner_id}`, then soft-delete all `list='shopping'` rows. `applyCreateRequest` with `list:'shopping'` forwards as `basket.add.request` (same sourceKey) instead of inserting; remove-request forwards `basket.remove.request`.
- Manifest: `publishes` += `basket.add.request`, `basket.remove.request`, `query.changed`; `provides:['dated.items']`.
- Routes: `POST /items {…, parentId?}` (child inherits `list`, `visibility`, `owner_id` from parent; parent must not itself have a parent → 400 `invalid`); `POST /items/:id/toggle` (edit) returns updated item; `GET /items?list=day` works.
- `answer['dated.items']`: items visible to `ctx.userId` (`visibleTo`) with `due` in range, no `parent_id`; `kind:'todo'`, `allDay:true` unless due has time, `href:'?p=calendar&pp.view=day&pp.date=<local due date>'` (todo has no page); `toggleUrl:'/api/m/todo/items/<id>/toggle'`; `createdBy: owner_id`. Publish `query.changed{name:'dated.items',source:'todo'}` after every write.
- Client: tabs Day/Week/Month/Deadline/Chores (no Shopping); rows via `ChecklistRow` with children and `progress`; "+ sub-item" in editor; ticking last open child asks "Tick parent too?" (inline confirm, not dialog).
- Calendar `#shopping` command publishes `basket.add.request`/`basket.remove.request` instead of todo events (update calendar manifest `publishes`).

- [ ] Step 1 failing tests: `subitems.test.ts`: child inherits list/visibility; grandchild → 400; parent wire has `progress {done:1,total:2}`. `dated.test.ts`: item due `2026-12-14` for user in range → one DatedItem with `toggleUrl` and `createdBy`; private item of `u1` not returned for `u2`; child items excluded; `runServerContractSuite` with `queryPrivacy`. `handover.test.ts`: two open + one done shopping rows → exactly two `basket.add.request` with `sourceKey 'todo:<id>'`, all shopping rows soft-deleted; second `setup` publishes nothing; `todo.create.request{list:'shopping'}` → publishes `basket.add.request`, inserts nothing. Calendar `shopping` command test: emits `basket.add.request`.
- [ ] Step 2 `pnpm --filter @dash/module-todo test && pnpm --filter @dash/module-calendar test -- shopping` → FAIL. Step 3 implement. Step 4 PASS incl. existing todo tests (update fixtures that used `shopping`). Step 5 commit `feat(todo): day list, sub-items, dated items, shopping hand-over to basket`.

### Task 9: Recipes server: data, CRUD, tags, plan, queries

**Files:** `modules/recipes/server/{index.ts,migrations.ts,recipes.ts,tags.ts,plan.ts,answers.ts,snapshot.ts}`, tests `modules/recipes/tests/{recipes,tags,plan,answers,server}.test.ts`

**Interfaces:**
- Tables per spec §5 (`m_recipes_recipes`, `m_recipes_ingredients`, `m_recipes_steps`, `m_recipes_tags`, `m_recipes_recipe_tags`, `m_recipes_plan`); `ingredients` also `qty_max REAL NULL`.
- `type RecipeInput = { title: string (1..200); description?: string; servings: int 1..50; prepMin?: int; cookMin?: int; sourceUrl?: string; imageBlob?: string; nutrition?: Nutrition; ingredients: Array<{ section?: string; raw: string; qty?: number|null; qtyMax?: number|null; unit?: Unit|null; name?: string; note?: string|null; category?: string }>; steps: Array<{ section?: string; text: string }>; tagIds: string[] }` — missing parsed fields are filled by `parseIngredient(raw)`/`guessCategory`.
- `type Nutrition = { kcal?: number; proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number; sugarG?: number; saltG?: number }` (per serving).
- Routes: `GET /recipes?q=&tags=` (view) → cards `{id,title,imageUrl,prepMin,cookMin,tagIds,servings}`; `GET /recipes/:id` (view) full; `POST /recipes` / `PUT /recipes/:id` (edit, `version` for conflicts like todo); `DELETE /recipes/:id` (edit, soft; also deletes future plan entries); `GET/POST/PATCH/DELETE /tags` (edit for writes; name unique case-insensitive); `GET /plan?from=&to=` (view, local dates) ; `POST /plan {recipeId,date,slot,servings,note?}`, `PATCH /plan/:id`, `DELETE /plan/:id` (edit); `GET /image/:blob` (view, `image/webp`, nosniff).
- `answers.ts`: `datedItems(ctx, args)` → one DatedItem per plan entry whose local date (household tz = requesting user's `timeZone` from `host.users()`) falls in range; `kind:'meal'`, `allDay:true`, `start` = local date at slot hour (breakfast 08, lunch 12, dinner 18, snack 15) converted to UTC, `icon:'recipe'`, `title:'<slot>: <recipe title>'`, `href:'?p=recipes&pp.view=recipe&pp.id=<recipeId>&pp.plan=<planId>'`, `toggleUrl:null`, `createdBy`. `shoppingNeeds(ctx,args)` → per plan entry in range × ingredient, `qty/qtyMax` scaled by `entry.servings / recipe.servings`, `key:'<planId>:<ingredientId>'`, `groupTitle:'<recipe> (<weekday>, <n> servings)'` via `t`-free English fallback, `groupDate` local date.
- Every write publishes `query.changed` for both names.

- [ ] Step 1 failing tests: create with ingredient raw `'200 g Mehl'` only → stored `qty 200, unit 'g', category 'bakery'|'pantry'` (whatever `guessCategory` says; assert equals `guessCategory('Mehl')`); tag name clash `Easy`/`easy` → 409; recipe filter `tags=t1` returns only tagged; plan entry servings 4 for recipe servings 2 → needs qty doubled, null qty stays null (Review Focus 5); time zone: user tz `Asia/Kolkata`, plan date `2026-12-14` dinner, args `from 2026-12-13T18:30Z to 2026-12-20T18:30Z` → included, with `from 2026-12-14T18:30Z` → excluded (Review Focus 4); deleting a recipe removes its future plan entries from both answers; `runServerContractSuite` incl. query cases.
- [ ] Step 2 `pnpm --filter @dash/module-recipes test` → FAIL. Step 3 implement. Step 4 PASS. Step 5 commit `feat(recipes): recipes, tags, meal plan, query answers`.

### Task 10: Recipes import

**Files:** `modules/recipes/server/import/{fetch.ts,jsonld.ts,microdata.ts,duration.ts,index.ts}`, fixtures `modules/recipes/fixtures/import/*.html` (hand-made, no copied site content: `jsonld-simple`, `jsonld-graph`, `jsonld-array-type`, `howto-sections`, `entities`, `broken-block`, `microdata`, `none`), tests `modules/recipes/tests/import.test.ts`

**Interfaces:**
- `POST /import {url}` (edit) → `{ draft: RecipeInput & { imageUrl?: string }, suggestedTags: string[], warnings: string[] }`; nothing persisted except the re-encoded image blob.
- `extractRecipe(html: string, baseUrl: string): { draft: Partial<RecipeInput>; imageSrc: string|null; keywords: string[]; warnings: string[] }` (pure).
- `parseIsoDuration('PT1H15M') === 75`; invalid → `null`.
- Fetch: `host.http.fetch(url, { maxBytes: 3_000_000, timeoutMs: 15_000, accept: 'text/html' })` (use whatever option names `host.ts:4-13` defines); image via the rss/daily image pipeline pattern (magic bytes → sharp → WebP, `limitInputPixels`).
- Text: strip tags + decode entities (sanitize-html with `allowedTags: []` as in `modules/rss/server/sanitize.ts`), trim, cap lengths (title 200, step 4000, ingredient 300, max 200 ingredients/steps).
- Nutrition: parse numbers from strings like `"320 kcal"`, `"12 g"`, `"1,2 g"`; `sodiumContent` mg → `saltG = sodium_g * 2.5`.

- [ ] Step 1 failing tests (Review Focus 1): each fixture → expected title/ingredients count/steps count; `jsonld-graph` finds Recipe in `@graph`; `jsonld-array-type` accepts `["Recipe","NewsArticle"]`; `howto-sections` keeps section names on steps; `entities` → `'Crème brûlée'` and no `<b>`; `broken-block` (first block invalid JSON, second valid) → draft from second + warning; `microdata` → title + ingredients; `none` → title from `<title>`/`og:title`, `warnings` contains `'no-structured-data'`; route with fetch rejecting → 502 `{code:'upstream'}` not 500; `http://127.0.0.1/` → guard error surfaces as 400 `forbidden`.
- [ ] Step 2 FAIL. Step 3 implement with `htmlparser2` `Parser` callbacks (collect `script[type=application/ld+json]` text, `itemprop` values, `<title>`, `meta[property=og:*]`). Step 4 PASS. Step 5 commit `feat(recipes): import from URL via JSON-LD and microdata`.

### Task 11: Recipes client (page + tile)

**Files:** `modules/recipes/client/{index.ts,Page.svelte,List.svelte,RecipeView.svelte,Editor.svelte,IngredientLines.svelte,ImportDialog.svelte,Planner.svelte,Tile.svelte,Detail.svelte,store.svelte.ts}`, tests `modules/recipes/tests/client.test.ts`

**Interfaces:** `Page` reads `params.view ∈ {'list','recipe','edit','plan'}` (default `list`), `params.id`, `params.plan`, `params.date`; uses `navigate` to switch. Tile: "Planned today" list (data from module-level snapshot `{ today: Array<{slot,title,recipeId}> }`), opens page. Detail = same as RecipeView for `dp.id` (contract requires Detail).

- [ ] Step 1 failing tests: list filters by TagPicker selection (calls `GET /recipes?tags=`); servings stepper 2→4 doubles `200 g` to `400 g`, `Salt to taste` unchanged; editor shows live parse of `'2 EL Olivenöl'` as `2 · tbsp · Olivenöl`; import dialog posts URL and opens editor prefilled, save calls `POST /recipes`; planner at width 400 renders a day list with "+" per day, at 1200 a 7-column grid; planning posts `{recipeId,date,slot,servings}`; `params.plan='new'&date=2026-12-14` opens plan form with date set; recipe view shows nutrition per serving (`kcal 320`) and hides absent fields; each plan entry shows a UserChip; `runClientContractSuite`. Bundle: client chunk < 60 KB gzip (`pnpm check` budget step).
- [ ] Step 2 FAIL. Step 3 implement (ChecklistRow for ingredients in cooking mode, TagPicker, UserChip). Step 4 PASS. Step 5 commit `feat(recipes): page with list, recipe view, editor, import, planner`.

### Task 12: Basket client

**Files:** `modules/basket/client/{index.ts,Page.svelte,RecipeStrip.svelte,Rows.svelte,AddItem.svelte,Tile.svelte,Detail.svelte,store.svelte.ts}`, tests `modules/basket/tests/client.test.ts`

**Interfaces:** consumes `BasketView` (Task 7) via `GET /view?tz=` and module-level snapshot refresh; `RangePicker` changes call `PUT /trip`.

- [ ] Step 1 failing tests: grouping toggle By aisle / By recipe (`t('module.basket.byAisle','By aisle')`), aisle view shows category headings in fixed order produce, bakery, dairy, meat, frozen, pantry, spices, drinks, other; recipe strip chip toggle posts `/groups/:id/toggle {on:false}` and row totals update from the response; tapping a chip expands that recipe's needs; ticked rows move into collapsed "In the basket (n)"; AddItem Enter posts `/items`; "New trip" asks inline confirm then posts `/trip/new`; rows show source titles and UserChips; `failed` non-empty shows a notice `t('module.basket.partial', 'Some sources could not be loaded')`; two snapshot pushes in a row with the same key ticked render one row (Review Focus 3, client side); `runClientContractSuite`.
- [ ] Step 2 FAIL. Step 3 implement. Step 4 PASS. Step 5 commit `feat(basket): page with range, recipe strip, grouped checklist`.

### Task 13: Calendar page, dated items, authorship

**Files:** `modules/calendar/manifest.ts` (`page:{order:10,title:'Calendar',icon:'calendar'}`, `queries:['dated.items']`, `subscribes` += `query.changed`), `modules/calendar/server/index.ts` (route `GET /dated?from=&to=` (view) → `host.query('dated.items', …, {as: req.user.id})`), `modules/calendar/client/{Page.svelte,Agenda.svelte,Day.svelte,Week.svelte,Month.svelte,TimeGrid.svelte,AddMenu.svelte,Filters.svelte,store.svelte.ts}`, tests `modules/calendar/tests/{dated,page}.test.ts`

**Interfaces:** Page reuses existing views; each view receives `extra: DatedItem[]` and renders them with `CalendarItem`; events get `user` from `creator_id` (local calendars) or subscription name (`creatorLabel`); `GET /events` wire gains `creatorId` if absent. Filters: kinds `event|todo|meal`, users (multi-select of `users`), stored in page params `pp.kinds`, `pp.users`. AddMenu on a day: Event (existing editor), Todo (inline quick-add form posting via `call('POST','/api/m/todo/items',{list:'day',title,due})`), Meal (`?p=recipes&pp.view=plan&pp.plan=new&pp.date=<d>`). Ticking an item with `toggleUrl` uses `call('POST', toggleUrl)` and refetches.

- [ ] Step 1 failing tests: `dated.test.ts`: route merges providers via `MockHost` providers and passes `as: req.user.id`; `query.changed{name:'dated.items'}` triggers a push. `page.test.ts`: week view shows event, todo and meal for 2026-12-14 with UserChips (`Anna` initials `A`); kind filter `todo` hides event and meal; user filter hides others' items; ICS event shows subscription name; ticking todo posts to `toggleUrl` and shows done; AddMenu Meal navigates to recipes plan URL with date; phone width default view agenda, PC week; `failed:['recipes']` shows partial notice.
- [ ] Step 2 FAIL. Step 3 implement. Step 4 PASS (all calendar tests). Step 5 commit `feat(calendar): full page with todos and meals, authorship chips, filters`.

### Task 14: End-to-end, budgets, docs

**Files:** `e2e/kitchen.spec.ts`, `docs/agents/modules/{recipes,basket}.md`, update `docs/agents/modules/{todo,calendar}.md`, `docs/agents/README.md` (queries + pages), `CHANGELOG.md`, `seed:demo` data (tools seed script) for recipes/plan/basket.

- [ ] Step 1 write `kitchen.spec.ts` (desktop + 400 px phone project): create recipe manually with 2 ingredients and tag "easy" → plan it next Monday for 4 → calendar week shows the meal with the creator chip → basket "Next week" shows scaled ingredients → switch recipe off → rows vanish → add "Milk" → tick → moves to "In the basket" → todo day list: add item with sub-item, tick both, calendar shows it done. Import uses a local fixture server route (no live network): serve `modules/recipes/fixtures/import/jsonld-simple.html` from the e2e test server and allow it via the test outbound config.
- [ ] Step 2 `pnpm e2e -- kitchen` → PASS; `pnpm check` → PASS (lint, typecheck, tests, contract suites, bundle budgets); fresh-clone CI repro per memory (`CI=true`, empty pnpm store) `pnpm install --frozen-lockfile && pnpm check && pnpm build` → PASS.
- [ ] Step 3 docs + changelog; commit `docs: kitchen modules, queries and pages`; push `feature/kitchen` to `DashboardApp`, open PR to `master`.
