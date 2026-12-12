# Pantry, leftovers and planned nutrition — design (2026-12-12)

Follow-up to `2026-12-11-kitchen-and-pages-design.md` ("Future"). The owner asked to "do everything" from the follow-up list, so the calls below are the builder's, made in line with the approved kitchen design (shared household data with authorship, PC full, phone view + edit, reuse ui kit and food helpers, modules talk only through the query API and events).

## Pantry (new module `pantry`)
- **What:** what the household has at home: name, quantity + unit (optional), aisle category, optional best-before date, who changed it and when. Household-shared like the basket.
- **Page** (`page: { order` right after basket, icon `pantry` }) grouped by category (reuse basket's grouping and `guessCategory`), +/− quantity buttons, inline edit, delete, add with the same parser as basket custom items (`parseIngredient`). Usable on a 360 px phone. Minimal tile: number of items, items past best-before.
- **Query `pantry.stock`** (new in the contract catalog): args `{}`; answer items `{ name (normalized), qty?, unit? }`. Provider: pantry.
- **Basket uses it:** after merging needs, subtract stock where units are compatible (same normalized unit, or convertible via the existing unit table). A fully covered need moves to a collapsed "At home" section with a "Buy anyway" toggle (per trip, like recipe on/off); a partly covered one shows "have 200 g". Unknown quantity in the pantry ("salt", no qty) counts as covered. Pantry failures never block the basket (`failed` → no subtraction, small note).
- **Back into the pantry:** basket action "Put ticked into pantry" calls the pantry route `POST /items/bulk` `{ items: [{ name, qty?, unit? }] }` through `PageProps.call` (pantry enforces its own edit grant); pantry merges by normalized name + compatible unit and records authorship. Only on success the basket clears those ticks (`POST /pantry/clear`); a refusal keeps them.
- **Not now:** barcode, prices, automatic consumption from cooking.

## Leftovers ("cook once, eat twice")
- A planned meal can say "also eat on <day(s)>" with servings per day. That creates linked plan entries (`leftoverOf: <plan id>`), shown as "Leftovers: <title>" in planner and calendar (`dated.items`), with no shopping needs of their own; the original entry's shopping needs scale to own + leftover servings. Deleting the original deletes its leftovers (confirm); moving it keeps them.

## Planned nutrition
- Planner page shows per-day and per-week totals (kcal, protein, carbs, fat) from each planned recipe's stated nutrition per serving × servings eaten (leftovers count on the day they are eaten). Days with a meal lacking nutrition are marked "partial". No calculation from ingredients (non-goal stays).
