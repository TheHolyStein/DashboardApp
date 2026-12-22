# Recipes (`modules/recipes`)

Household recipe database (manual entry or import from a URL), tags, weekly meal plan; answers `dated.items` (meals) and `shopping.needs` for calendar and basket. Full page + minimal tile ("planned today"). Module id `recipes`, scope `shared`, `multiInstance: false`, `defaultLevel: edit`, levels `view|edit`, `page: { order: 20 }`, `provides: [dated.items, shopping.needs]`, `publishes: [query.changed]`, outbound `publicUrl`. Package `@dash/module-recipes` (deps `htmlparser2`, `sanitize-html`, `sharp`).

## Files

| Path | Role |
|---|---|
| `manifest.ts` | manifest; job `today` (900 s, always, per module) so the tile rolls over at midnight; job `sweep-images` (daily) deletes unused import images |
| `server/index.ts` | `createServer()`: routes, answers, job, pushes |
| `server/recipes.ts` | `RecipeInput`/`RecipeUpdate` zod, create/update/delete/list/get, ingredient parsing at save, versions |
| `server/tags.ts` | Tag CRUD (name unique NOCASE) |
| `server/plan.ts` | Plan entries, slots (`breakfast|lunch|dinner|snack`, hours 8/12/18/15), local-date helpers |
| `server/answers.ts` | `dated.items` and `shopping.needs` answers (requester time zone, scaling) |
| `server/snapshot.ts` | Tile snapshot `{today:[{slot,title,recipeId}]}` (first admin's zone) |
| `server/import/` | `fetch`, `jsonld`, `microdata`, `duration`, `clean`, `images`, `index`: URL -> draft |
| `server/migrations.ts` | Migration 1: recipes, ingredients, steps, tags, recipe_tags, plan; migration 2: `plan.leftover_of` + index |
| `client/Page.svelte` | Tabs Recipes / Meal plan; views list, recipe, edit, plan from `params.view` |
| `client/{List,RecipeView,Editor,IngredientLines,ImportDialog,Planner,Tile,Detail}.svelte`, `store.svelte.ts` | List with search + tag filter, recipe with servings stepper, editor, per-line "Correct", import dialog, week planner (tray + drag on wide, day list under 640 px) |
| `fixtures/import/*.html` | Hand-written import pages (JSON-LD simple/graph/array type, microdata, howto sections, entities, broken block, none) |
| `tests/` | `recipes`, `tags`, `plan`, `answers`, `import`, `server` (contract suite), `client`, `helpers` |

## Interfaces

| Method path | Level | Notes |
|---|---|---|
| GET `/recipes` | view | `?q=&tags=<id,id>` -> `RecipeCard[]` |
| GET `/recipes/:id` | view | full `Recipe` (ingredients, steps, nutrition, tagIds, version) |
| POST `/recipes` | edit | `RecipeInput` |
| PUT `/recipes/:id` | edit | `RecipeUpdate` with `version`; stale -> 409 carrying the current recipe |
| DELETE `/recipes/:id` | edit | also removes plan entries dated today or later |
| POST `/import` | edit | `{url}` -> `{draft, suggestedTags, warnings}`; nothing saved |
| GET/POST `/tags`, PATCH/DELETE `/tags/:id` | view/edit | duplicate name -> 409 |
| GET `/plan` | view | `?from=&to=` (local dates) |
| POST `/plan`, PATCH/DELETE `/plan/:id` | edit | `{recipeId, date, slot, servings, note?, leftovers?: [{day, servings, slot?}]}`; PATCH takes the same minus recipeId, and `leftovers` there replaces the whole set (`[]` clears; omitted keeps; moving a meal keeps them) |
| GET `/image/:blob` | view | stored WebP (`imp:<hash>` blobs) |

**Import** (`server/import`): `host.http.fetch` (publicUrl rule, SSRF guard; HTML only, size cap) -> one htmlparser2 pass collects JSON-LD blocks, title, og:*, microdata -> `mapRecipe` (name, yield, ISO durations, ingredients, steps incl. HowToSection, nutrition, keywords) -> text cleaned to plain text -> image fetched and re-encoded to one 1600 px WebP blob (failure only adds a warning). Warnings: `invalid-json-ld`, `no-structured-data`, `servings-defaulted`, `image-failed`, `image-blocked`, `parse-error`. Hostile-page caps: depth 8, 200 ingredients, 100 steps, 50 keywords, 20k chars per microdata property. Errors: guard refusal 403 `forbidden`, fetch failure 502 `upstream`, non-HTML or bad URL 422.

**Leftovers**: a planned meal can carry up to 3 linked plan entries (`leftover_of` = original id) on distinct days after the meal and at most 7 days later (else 422); slot defaults to the meal's. Entries expose `leftoverOf`, `leftovers: [{id, day, slot, servings}]` (on the original) and `nutrition` (recipe's per serving). Deleting the original deletes its leftovers; deleting a leftover keeps the original; a leftover cannot take `leftovers`. `dated.items`: leftovers have id `leftover:<planId>` (the flag; DatedItem has no spare field) and title `Leftovers: <title>`; they add no `shopping.needs`, and the original's needs and `groupTitle` scale to own + leftover servings.

**Planner**: "Also eat on…" fieldset in the entry form (max 3 rows); leftover entries show "↺" and share a colour (`data-hue`, dashed bar) with their meal; removing a meal with leftovers asks first. Day and week nutrition totals (`client/nutrition.ts`, pure `nutritionTotals`): per-serving kcal/protein/carbs/fat x servings eaten, leftovers on their eating day; a "partial" badge when a meal lacks any of the four values (treated as 0).

**Ingredient parsing**: `parseIngredient`/`guessCategory`/`scale` from `@dash/module-kit/food`. If a posted ingredient carries qty/qtyMax/unit it is stored as sent; otherwise all structured fields come from `raw`.

**Answers**: `dated.items` = one `kind: 'meal'` per plan entry whose local day (requester zone) overlaps `[from, to)`, start = slot hour in that zone, `createdBy`, `href` to the planner, `toggleUrl: null`. `shopping.needs` = ingredients x `entry.servings / recipe.servings` (null qty stays null, ranges scale both ends), `key = <planId>:<ingredientId>`, `groupId = planId`, `groupTitle`, `groupDate`.

**DB** (`m_recipes_`): `recipes` (+ `version`, `deleted`: delete is soft, so queries must filter `deleted = 0`), `ingredients` (pos, qty, qty_max, unit, name, note, category, raw, section), `steps`, `tags`, `recipe_tags`, `plan` (recipe_id, date, slot, servings, note, created_by, `leftover_of` from migration 2).

**i18n**: `module.recipes.*` (see components; all strings through `t`).

## Flow

1. Create/edit: Editor posts structured lines (typed lines as `raw` for the server to parse); 409 shows "Someone else changed this recipe".
2. Plan: planner `POST /plan`; every recipe/plan write publishes `query.changed` for both queries and pushes the tile snapshot.
3. Calendar and basket re-ask on `query.changed`.
4. Import: dialog -> `POST /import` -> draft opens in the Editor (`id = new`); user confirms with Save.

## Invariants / gotchas

- Import hits the network only through `host.http`; no local test server can be reached in e2e (private addresses refused), so the e2e import test intercepts `/api/m/recipes/import` in the browser.
- Imported images are tracked under store key `import-image:<blob>`; `sweep-images` deletes those older than 24 h that no recipe uses (`server/import/index.ts`).
- `imageBlob` is only regex-checked (`^[A-Za-z0-9:_-]{1,100}$`), existence not verified.
- Tile/plan "today" uses the first admin's zone; answers use the requester's zone.
- Planner `now` is a prop owned by `Page`; no `Date.now()` in server code.

## Tests

- Run: `pnpm --filter @dash/module-recipes test`; typecheck `pnpm --filter @dash/module-recipes typecheck`. No live network; import tests use `fixtures/import/`.
- E2E: `e2e/kitchen.spec.ts`.

## Extend here

- New import source (e.g. another schema): add a mapper beside `jsonld.ts`, feed `mapRecipe`, add a fixture and a case in `tests/import.test.ts`.
- New nutrient: `Nutrition` zod in `server/recipes.ts`, `RecipeView.svelte`, `Editor.svelte`.
- New slot: `SLOTS`/`SLOT_HOUR` in `server/plan.ts` and the planner select.
