# Matrix (`matrix`)

Eisenhower matrix: sort tasks into four quadrants (do now, schedule, delegate, drop).

- Tile: 2x2 grid with the open count and the oldest open item per quadrant.
- Detail: all quadrants with add, edit title and note, move between quadrants, complete and reopen, delete (with confirmation) and "send to todo list".
- "Send to todo list" publishes `todo.create.request` (list chosen by the server default `day`, no due date) and marks the item done here.
- Setting `visibility`: `shared` (one household matrix, everyone with access sees it) or `private` (only the instance owner; the tile pushes no data, the owner's client loads it).
- Edit controls appear for the instance owner at edit level.

Tests: `pnpm --filter @dash/module-matrix test`.
