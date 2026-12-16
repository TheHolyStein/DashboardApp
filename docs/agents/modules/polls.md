# Polls (`modules/polls`)

Shared household polls. Module id `polls`, version 0.1.0, scope `shared`, `multiInstance: false`, no settings/config. Voting is `view` level (caller's own state); create/close/delete are `edit`.

## Files

| Path | Role |
|---|---|
| `manifest.ts` | manifest, job `closeDue`, types `Snapshot`, `SnapshotPoll`, `WirePoll`, `WireOption`, `PollList`, limits |
| `server/index.ts` | migration 1, `setup`, `closeDue` job, routes, `rev` counter, notifications |
| `server/polls.ts` | DB reads: `listFor` (per-caller wire list), `snapshotOf` (shared), `minePerPoll`, `isOpenAt`, `pct` |
| `client/Tile.svelte` | open polls not yet voted by viewer (via `GET /mine`), one-tap vote |
| `client/Detail.svelte` | create form, open and closed lists, reloads when snapshot `rev` changes |
| `client/PollCard.svelte` | one poll: option bars, vote, add option, close/delete |
| `fixtures/tile.json` | shared snapshot sample |
| `tests/routes.test.ts`, `tests/client.test.ts`, `tests/server.test.ts` | route/privacy/job tests, component tests, contract suites |

## Interfaces

| Route | Level | Notes |
|---|---|---|
| `GET /polls` | view | `PollList {rev, polls: WirePoll[]}` for the caller; open first, then 30 latest closed |
| `GET /mine` | view | `{rev, mine: {pollId: optionIds[]}}` caller's choices on open polls |
| `POST /polls` | edit | body `{question<=200, options[2..10]<=80 each, multiple, anonymous, allowAdd, closesInMin?}`; 422 on bad/duplicate options; notifies all users except creator |
| `POST /polls/:id/vote` | view (viewWrites) | body `{optionIds}`; replaces caller's vote; `[]` withdraws; 404, 409 closed, 422 unknown option or >1 on single |
| `POST /polls/:id/options` | view (viewWrites) | body `{label}`; only if `allowAdd`; 403 off, 409 duplicate, 422 at 10 options |
| `POST /polls/:id/close` | edit | creator or admin else 403; notifies creator if closer differs |
| `DELETE /polls/:id` | edit | creator or admin; 204; removes votes |

Snapshot (module-wide, `push(null, ...)`): `{rev, openTotal, polls: SnapshotPoll[<=6]}` open polls newest first; options carry `{id,label,count?}` only (count absent for open anonymous polls). No user ids, names or per-user choices.

Per-user "my vote" decision: NOT in a snapshot. A shared snapshot cannot know the viewer and a per-instance snapshot would show the owner's votes on a shared page. The client fetches `GET /mine` (and `GET /polls`) as the caller.

Tables: `m_polls_polls` (question, flags, created_by, created_at, closes_at, closed_at), `m_polls_options` (poll_id, label, position), `m_polls_votes` (PK option_id+user_id, poll_id, voted_at). Job `closeDue` every 60 s: sets `closed_at = closes_at`, notifies creator (`m.polls.notify.closed`), pushes. Notification keys: `m.polls.notify.new`, `m.polls.notify.closed` (var `question`).

Anonymous open polls: no per-option `count`/`pct` in any response or snapshot (fields absent), only `totalVoters` and the caller's own `mine`; counts appear once closed (manual or by job). UI says "Results appear when the poll closes." Cap: 50 open polls (`MAX_OPEN_POLLS`), `POST /polls` answers 409 beyond it; Detail shows a message instead of the form.

## Flow

1. `setup`: pusher and `rev = host.now().getTime()`; NO push (stream not connected yet). First snapshot goes out on `onInstanceChange` added and on the first `closeDue` run (`started` flag).
2. Any change: `changed()` bumps `rev`, pushes the shared snapshot. Detail reloads `GET /polls` when pushed `rev` differs from held.
3. Voting: transaction deletes the caller's rows for the poll and inserts the new set.
4. A poll is open while `closed_at` is null and `closes_at` is null or in the future (votes are refused 409 even before the job runs).

## Invariants / gotchas

- Anonymous polls: `listFor` omits `voters` and returns only the caller's own `mine`; the table stores user ids (needed to change votes) but no response or snapshot exposes them. Tested in `tests/routes.test.ts` (privacy).
- Percent is of distinct voters, so multiple-choice bars can exceed 100% in sum.
- Sorting by `created_at` ties within one ms are arbitrary; tests find polls by question.
- Edit controls need `level === 'edit' && isOwner` (client contract); voting buttons carry no `data-edit`.
- Close time is `closesInMin` from the server clock, no client clock or zone math.

## Tests

`pnpm --filter @dash/module-polls test`; `pnpm check:module polls`. Mock router `call(method, path, {level, user, body})`; time via `createMockHostWithSetup(server, {now})` and `host.advance`.

## Extend here

- New poll flag: migration id 2 `ALTER TABLE`, extend `PollRow`, `listFor`, `NewPoll` in `server/index.ts`, `WirePoll`, `PollCard.svelte`.
- Result visibility rules (hide until voted): change `listFor` only; never add voters for anonymous polls.
