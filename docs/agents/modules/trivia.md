# Trivia (`modules/trivia`)

Question of the day from Open Trivia DB with bundled fallback, one answer per user per day, household scoreboard and streaks. Scope `shared`, `multiInstance: false`, version 0.1.0.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | manifest, `config` (timeZone, category, difficulty), types `Snapshot`, `Mine`, `HistoryItem`, `ScoreRow`; outbound `opentdb.com`; job `daily` |
| `server/index.ts` | migration, `daily` job, routes, `parseOpenTdb`, `bundledFor`, snapshot/mine builders |
| `server/text.ts` | `decodeEntities` (one pass, named + numeric), `plain(input, max)` |
| `server/day.ts` | `localDay`, `addDays`, `dayNumber`, `shuffleWith` (injected random), `streak` |
| `server/bundled.ts` | 15 English fallback questions |
| `client/Question.svelte` | question + answer buttons or result; shared by Tile and Detail |
| `client/Tile.svelte`, `client/Detail.svelte` | tile (buttons if `size.h >= 2`; a compact tile shows an Answer button that calls `openDetail`), detail (question, scoreboard, 7-day history) |
| `fixtures/tile.json`, `fixtures/opentdb.json` | snapshot sample; recorded API response with entities |
| `tests/` | `server.test.ts` (suite, `viewWrites: ['POST /answer']`), `routes.test.ts`, `logic.test.ts`, `client.test.ts` |

## Interfaces

- Config: `timeZone` (default `''` = first admin's zone, else UTC; invalid falls through), `category` int 0..99 (0 any), `difficulty` any|easy|medium|hard. Settings `{}`.
- Shared snapshot (`push(null)`): `{date, qid, question, category, difficulty, source: 'opentdb'|'bundled', choices[], answeredToday: names[], scoreboard: {name, correct30, streak}[]}`. Never contains the correct answer or anyone's choice.
- Routes (all `view`): `GET /mine` -> `Mine {date, qid, answered, choice, correct, correctAnswer (null until answered), streak}`; `POST /answer {qid, choice 0..3}` -> `Mine` (409 if already answered or `qid` is not the current question's id (`qidOf` = hash of date|question|stored choices; changes on a swap/new day), 404 before the day's question exists, 422 bad index); `GET /history` -> last 7 days before today `{..., correctAnswer, myChoice}`.
- Why `view` for answering: it writes only the caller's own row, once per day, never edited.
- Job `daily` (300 s, per module): `ensureToday` then push. Fetch `https://opentdb.com/api.php?amount=1&type=multiple[&category=][&difficulty=]`, zod (`response_code` 0, 3 incorrect answers), entities decoded, lengths capped (question 300, answer 100), duplicate answers rejected. Failure -> `bundledFor(date)` = `BUNDLED[dayNumber % 15]`. A failed fetch is stored in module KV `failedAt`; upgrading a bundled day is retried at most once an hour (a new day always tries once).
- DB: `m_trivia_days(date PK, question, category, difficulty, source, choices JSON (shuffled), correct, created_at)`, `m_trivia_answers(date, user_id, choice, correct, answered_at, PK(date,user_id))`.
- i18n keys: `m.trivia.*`.

## Flow

Job: today in household zone -> row exists with source opentdb: done; bundled with no answers: retry fetch and replace (UPDATE guarded by NOT EXISTS answers); none: fetch else bundled; then push snapshot. Answer: insert in a transaction (dup -> 409), push (scoreboard/answeredToday), return `Mine`. Client Tile/Detail load `/mine` on mount and whenever `data.date` or `answeredToday.length` changes.

## Invariants / gotchas

- `host.config()` and `host.users()` are async.
- Streak = consecutive days with a correct answer ending today, or yesterday while today is unanswered. Scoreboard lists users with a correct answer in 30 days or a streak.
- Choices are shuffled once with a CSPRNG (`createServer(rand)` injects the source in tests; order is not derivable from public data) and stored; correct answer is a string compared to the picked choice.
- Never render remote text as HTML; choices/questions are in `data-user`.
- A shared (non-owner) viewer still calls `/mine`/`/answer`: they are caller-scoped on purpose.

## Tests

`pnpm --filter @dash/module-trivia test` (or `pnpm check:module trivia`). Fixture-only, `host.respond('opentdb.com', ...)`; deterministic `now`/`advance`.

## Extend here

New source: add a parser returning `Fresh` in `server/index.ts` and an outbound host. More bundled questions: edit `bundled.ts` (update the length assertion in `logic.test.ts`).
