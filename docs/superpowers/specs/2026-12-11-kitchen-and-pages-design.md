# Kitchen, full pages and module queries: design

Date: 2026-12-11. Status: draft for owner approval. Base: `build/dashboard` after plan 09 (all v1 modules shipped).

## Intent

The household wants to plan and run the week from one place, on PC and phone:

1. Calendar as a **full page** reached from a top-bar button.
2. Todo with proper **daily / weekly / monthly** checklists: bullet points with tick boxes, clickable rows.
3. **Recipes**: a household recipe database, added manually or **imported from a URL** (ingredients, instructions, nutrients when the site provides them), with **custom tags** ("easy", "protein rich").
4. **Meal planning**: put recipes on calendar days, visually like todos, e.g. plan next week.
5. **Basket**: the ingredients needed for a chosen range ("this week", custom) from planned recipes plus manually added items.
6. Basket **visually organised**: show ingredients per recipe, switch a recipe on/off for this trip, tick items off.
7. Calendar shows **who added what** (todos, meals, events).

Why generalise: the owner wants features and design built once and reused. Every new piece below is a generic mechanism (pages, queries, dated items, checklist rows, tags, range picker, user chip) with these features as its first users.

## Goals

- Everything usable on PC; on phone, Calendar, Recipes and Basket are fully viewable **and editable** (touch-sized controls, single column).
- Existing functionality is changed/improved rather than duplicated (todo shopping list becomes the basket; calendar's `#shopping` feeds the basket).
- Shared household data with authorship on every item.

## Non-goals (this step)

- Pantry / stock tracking. Design keeps room for it (see Future).
- Dashboard tile pages improvements: not a priority. New modules ship minimal tiles only (required by the contract).
- Nutrition calculation from ingredients; only nutrients the source states (or the user types).
- Price tracking, store integrations, barcode scanning.

## Anti-goals

- Two shopping lists that disagree.
- A cross-module mechanism that lets one module read data the requesting user may not see.
- Browser fetching recipe sites, or unsanitised imported HTML (global constraints).

## Constraints (from CLAUDE.md, unchanged)

Modules import only `@dash/contract`, `@dash/module-kit`, `@dash/ui`; modules never import each other. Contract and module-kit changes go through the orchestrator. Outbound HTTP only via `host.http` (recipe import uses a `publicUrl` outbound rule, so the SSRF guard applies). Imported text sanitised server-side; images fetched, re-encoded (sharp, as rss/daily do) and served by the server. `host.now()` for time. Strings through `t()`. New deps within the licence list (`docs/security/licences.md`). Bundle budgets: each module client chunk < 60 KB gzip, shell < 150 KB gzip.

## Approaches considered

- **A. One "kitchen" module** owning recipes, plan and basket, plus a dated-items event feed to calendar. Simplest data flow; but adds no general way for modules to read each other.
- **B. Three modules over events with replicated snapshots.** Copies drift; every recipe edit ripples through two modules. Rejected.
- **C. Typed cross-module query API in the contract (chosen by owner).** Any module can ask providers for data on behalf of the current user. Largest core change, most general: calendar, basket and future modules (pantry, briefing) all reuse it.

## Design

### 1. Contract: module queries (core track, orchestrator)

A **query catalog** next to the event catalog (`packages/contract/src/queries.ts`): each query name has a zod `args` schema and a zod `result` item schema. Adding a query = adding a key.

Manifest gains:

```ts
provides?: ReadonlyArray<QueryName>;   // queries this module answers
queries?:  ReadonlyArray<QueryName>;   // queries this module may ask
```

Server side:

```ts
// provider (ModuleServer)
answer?: { [Q in QueryName]?: (ctx: QueryCtx, args: QueryArgs<Q>) => Promise<QueryResult<Q>[]> };
// caller (host)
host.query<Q>(name: Q, args: QueryArgs<Q>, opts: { as: UserId }): Promise<QueryAnswer<Q>>;
// QueryAnswer = { items: Array<QueryResult<Q> & { source: ModuleId }>; failed: ModuleId[] }
```

Rules (core enforces):
- `as` is the requesting user; `QueryCtx` carries `{ user, now }`. The provider applies **its own visibility rules** for that user (same functions its routes use). Core additionally drops all results from a provider module the user has no grant for.
- Only declared pairs work: caller must list the name in `queries`, provider in `provides`; validated at load (`validateManifest`) and at call.
- Fan-out to all enabled providers in parallel, per-provider timeout (default 2 s), results validated against the result schema; a failing/slow provider lands in `failed`, never fails the whole answer.
- In-process calls only (single Node process); no HTTP.
- Change notification reuses the bus: event `query.changed { name, source }` that providers publish when data behind a query changes; callers subscribe and refresh/push.

module-kit gains: a `MockHost.query` with registered fake providers and a contract-suite case ("answers validate against the result schema; hidden items never leak to another user").

First two queries:

```ts
'dated.items': {
  args: { from: string; to: string },            // UTC ISO, half-open
  result: { id: string; kind: string;            // 'todo' | 'meal' | ... free per provider
            title: string; start: string; end: string | null; allDay: boolean;
            icon: string | null; color: string | null;
            done: boolean | null;                // checkable items
            createdBy: UserId | null;            // for the user chip
            href: string }                       // shell route to open it, e.g. '/p/recipes?plan=<id>'
}
'shopping.needs': {
  args: { from: string; to: string },
  result: { key: string;                         // stable per (source item, ingredient)
            name: string; qty: number | null; unit: string | null;
            category: string | null;             // aisle/group
            groupId: string; groupTitle: string; // e.g. plan entry "Lasagne (Mon, 4 servings)"
            createdBy: UserId | null }
}
```

### 2. Contract + shell: full pages and top-bar buttons (core track C/contract)

Manifest gains `page?: { order: number; titleKey: string; title: string; icon: string }`; `ModuleClient` gains `page?: Component<PageProps>` (PageProps = DetailProps + `params` from the URL query + `navigate(params)`).

Shell:
- Route `/p/<moduleId>` renders the module's page full-width inside the shell (top bar stays). Deep links via query string (`/p/calendar?view=week&date=2026-12-14`).
- **Top bar right**: one icon button per enabled module with a `page`, ordered by `page.order`, before colour-mode and account. Active page highlighted. Keyboard reachable, `aria-current`.
- **Phone (narrow)**: the page buttons move to a fixed **bottom tab bar** (icons + short label, 44 px targets); page tabs of dashboard pages go into the top bar's menu.
- Visibility follows the existing grant model: no grant, no button, server refuses routes anyway.

Calendar gets `page` by reusing its existing Detail views (agenda/day/week/month) at full size.

### 3. UI kit additions (`packages/ui`, track C)

- `ChecklistRow`: tick box (44 px on touch), title, optional meta line, optional children (sub-bullets, indented, each tickable), click on row opens / edits, strike-through + fade when done, reduced-motion aware. Used by todo, basket, recipe ingredient list ("cooking mode" ticks).
- `TagPicker` + `TagChip`: choose/create tags with colour, filter mode. Tags data stays in the owning module; the component is generic.
- `RangePicker`: Today / This week / Next week / This month / Custom (two dates); week start from user locale.
- `UserChip`: initials + colour derived from the user, name on hover/long-press. Shell exposes the household user list (`id, displayName`) to module clients through `PageProps`/`TileProps` (read-only, already known to the server).
- `CalendarItem`: the visual for a dated item (icon, colour bar, title, user chip, done state), used by calendar views for events, todos and meals alike.

### 4. Todo changes (`modules/todo`)

- New list **`day`** (daily) next to `week`, `month`; `TodoList` enum gains `'day'` (contract change). Recurrence already exists (`repeat_unit` day|week|month) and is reused for daily routines.
- **Sub-bullets**: column `parent_id` on `m_todo_items` (one level deep). Parent shows `2/5` progress; ticking all children offers to tick the parent. Children inherit visibility and list from the parent.
- Rendering moves to `ChecklistRow`; tabs Day / Week / Month / Deadline / Chores.
- **Shopping list moves out**: list `shopping` is migrated into the basket module (see 6). `todo.create.request` with `list: 'shopping'` is still accepted for one release and forwarded as `basket.add.request`, then removed.
- Provides `dated.items` (`kind: 'todo'`, due items, `createdBy = owner_id`), publishes `query.changed` on change.

### 5. Recipes module (`modules/recipes`, new)

Scope `shared` (household). Page + minimal tile ("planned today").

Data (prefix `m_recipes_`):
- `recipes`: id, title, description, servings, prep_min, cook_min, source_url, image_blob, nutrition_json (per serving: kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, salt_g; all nullable), created_by, created_at, updated_at, deleted.
- `ingredients`: id, recipe_id, pos, qty (nullable number), unit (nullable, normalised), name, note ("finely chopped"), category, raw (original line), section ("For the sauce").
- `steps`: id, recipe_id, pos, text, section.
- `tags`: id, name, colour; `recipe_tags`: recipe_id, tag_id.
- `plan`: id, recipe_id, date (local date), slot (`breakfast|lunch|dinner|snack`), servings, note, created_by, created_at.

Pages / views (one page, tabs):
- **Recipes**: grid of cards (image, title, time, tag chips), search, tag filter (TagPicker in filter mode), "+ New", "Import from URL".
- **Recipe**: header (image, servings stepper that scales quantities live, times, nutrition per serving), ingredients as ChecklistRows (cooking mode), numbered steps, tags; Edit; "Plan…" (date + slot + servings).
- **Editor**: manual create/edit; ingredients as lines in a textarea or row editor, each parsed on the fly (shows qty/unit/name split, correctable); steps reorderable; tags.
- **Plan**: week view (Mon–Sun columns on PC, day list on phone) with slots; drag a recipe card into a day (PC), "+" per day (phone); each entry shows recipe, servings, UserChip.

Import (server):
1. `POST /api/m/recipes/import { url }` (level `edit`) → `host.http.fetch` with `publicUrl` outbound, size cap 3 MB, timeout.
2. Parse HTML with `htmlparser2` (MIT, already a transitive dep of `sanitize-html`; becomes direct): collect `<script type="application/ld+json">`, find schema.org `Recipe` (also inside `@graph`, arrays). Map `name, description, recipeYield, prepTime/cookTime/totalTime (ISO-8601 durations), recipeIngredient, recipeInstructions (string | HowToStep | HowToSection), nutrition (NutritionInformation), image, keywords/recipeCategory`.
3. Fallback when no JSON-LD: microdata `itemprop` scan; then title + `og:image` only, user fills the rest.
4. Ingredient lines → **ingredient parser** (own code, pure function, fixture-tested): fractions (½, 1/2, 1 ½), ranges (2–3), units EN + DE (g, kg, ml, l, tsp/TL, tbsp/EL, cup, piece/Stück, pinch/Prise, can/Dose, clove/Zehe …) normalised to a small unit table; rest = name + note. Category guessed from a keyword table (produce, dairy, meat/fish, bakery, pantry, frozen, spices, drinks, other), editable.
5. All text sanitised to plain text; image re-encoded to WebP and stored as a blob.
6. Result is returned as a **draft** shown in the editor; nothing saved until the user confirms. Suggested tags from `keywords` are offered, not auto-created.

Provides `dated.items` (`kind: 'meal'`, one per plan entry, `href` to the recipe with plan id, `createdBy`) and `shopping.needs` (plan entries in range × ingredients scaled to planned servings; `groupId = plan id`). Publishes `query.changed`.

### 6. Basket module (`modules/basket`, new; replaces todo's shopping list)

Scope `shared`. Page + small tile (open items count).

Data (prefix `m_basket_`):
- `items`: manual items: id, name, qty, unit, category, note, created_by, created_at, done, done_at, done_by, deleted. (Migrated from todo `list='shopping'` rows; `source_key` kept for idempotent requests.)
- `state`: per-trip state for needs from providers: key (`shopping.needs` key), done, done_by, done_at.
- `groups_off`: group ids (plan entries) switched off for this trip.
- `trip`: current range (from/to or preset) shared by the household.

Behaviour:
- Page header: `RangePicker` (default "This week"), "New trip" (clears ticks and switch-offs, keeps manual undone items), grouping toggle **By aisle / By recipe**.
- Needs = `host.query('shopping.needs', range)` + manual items. Merge rule in aisle view: same normalised name + compatible unit → summed (g/kg, ml/l converted; incompatible units listed side by side), row meta shows source recipes ("Lasagne, Bread") and UserChips.
- **Recipe strip** at top: one chip per planned meal in range (recipe, day, servings) with on/off toggle; tap expands that recipe's ingredients. Off → its quantities leave the totals.
- Rows are `ChecklistRow`s; ticked rows sink to a collapsed "In the basket" section. "Add item" inline field with category auto-guess (same keyword table, via shared helper in module-kit or ui, decided in planning).
- Live sync between household members via the existing push snapshots (two people shopping at once see ticks appear).
- Subscribes `query.changed` for `shopping.needs`; handles `basket.add.request` (new event; calendar `#shopping` publishes it instead of `todo.create.request`).

### 7. Calendar changes (`modules/calendar`)

- Full page (section 2), default view week on PC, agenda on phone.
- Asks `dated.items` for the visible range and renders todos and meals inline with events using `CalendarItem`; checkable todo items can be ticked in the calendar (goes through the provider's own route via `href` action, or opens it; decided in planning).
- **Who added what**: every item shows a `UserChip` (events: the creating user for local calendars, subscription name for external ICS/CalDAV; todos/meals: `createdBy`). Filter: by user, by kind (events / todos / meals).
- "+" on a day offers: Event, Todo, Meal: Todo/Meal open the providing module's page with the date prefilled (`/p/recipes?plan=new&date=…`).
- `#shopping` command publishes `basket.add.request`.

### Phone

All three pages single-column under the narrow breakpoint, bottom tab bar, 44 px targets (rule exists), editors as full-screen sheets, no hover-only actions (long-press = hover equivalents). Plan view on phone is a day list with "+".

## Future (kept in mind, not built)

- **Pantry**: a `pantry` module providing `pantry.stock` query; basket subtracts stock and offers "put ticked items into pantry". Basket's merge/normalised-unit code is written so a stock subtraction step can be inserted.
- Briefing could ask `dated.items` instead of the per-module day summaries.
- Leftovers / "cook once, eat twice" plan links; nutrition per day/week from planned meals.

## Decided by the owner

Approach C; shared household data with authorship; PC full, phone view+edit for calendar/recipes/basket; dashboard tile pages not a priority; manual recipes as well as import; tick off + per-trip on/off, no pantry now; improve existing features (todo shopping list → basket) instead of duplicating.

## Left to the builder (planning)

Exact zod schemas and route list per module; how calendar ticks a todo (direct provider action vs open); whether the category keyword table lives in module-kit or is duplicated; plan ordering and branches per CLAUDE.md ownership (contract/module-kit/shell first by the orchestrator, then todo, recipes, basket, calendar in parallel).

## Calls made after the builder check (owner may override)

1. **Shopping migration**: basket ships first with the `basket.add.request` consumer. Todo's next migration publishes one `basket.add.request` per open `shopping` row (`sourceKey = todo:<id>`, idempotent), then soft-deletes those rows; done rows are dropped. During the one-release overlap todo forwards `todo.create.request{list:'shopping'}` the same way.
2. **Query authorisation**: results from a provider are returned only if the requesting user has a grant on the provider module (no grant on recipes → no meals in calendar). New `shared` modules recipes and basket default to `edit` for every household user.
3. **Ticking in calendar**: `dated.items` result gains `toggleUrl: string | null` (a provider route, level `edit`, POST with CSRF). Calendar client calls it; the provider enforces its own permission. No extra query type.
4. **Creator**: `dated.items` result gains `creatorLabel: string | null` for non-user sources (e.g. ICS subscription name); UserChip shows `createdBy` if set, else the label. Calendar renders its own events natively (not via the query) and filters by kind/user client-side.
5. **Trip state**: needs keys are `<planId>:<ingredientId>`. "New trip" and a range change clear `state` and `groups_off` household-wide. Ticks whose key no longer appears are dropped silently on next read; deleted plan entries vanish from the basket.
6. **Units/merge**: unit table g, kg, ml, l, tsp, tbsp, piece, pinch, can, clove, bunch, cup (EN + DE aliases). Conversions only g↔kg and ml↔l. Merge on normalised name (lower-case, trimmed, simple EN/DE plural strip via a small table); anything else shown side by side.
7. **Daily list**: `day` is a list like `week`/`month` (things for today). Items from earlier days that are still open show as overdue. Daily routines use the existing recurrence (`repeat_unit: day`): ticking spawns tomorrow's copy, which resets the routine each day. `week`/`month` behave as today.
8. **Phone tab bar**: up to 4 page tabs, the rest under "More"; dashboard page tabs move into the top-bar menu on narrow screens only.
