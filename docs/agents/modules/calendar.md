# modules/calendar

Shared calendars (local + read-only ICS subscriptions), recurring events, reminders, `@/#/!` commands in titles, CalDAV access, tile + detail views. Events are stored as raw ICS (source of truth); indexed columns derive from it. Module id `calendar`, scope `shared`, `multiInstance: true`, levels `view|edit`. Package `@dash/module-calendar` (deps: ical.js 2.2.1 patched, fast-xml-parser, zod).

## Files

| path | role |
|---|---|
| manifest.ts | id, tile sizes, `settings`/`config` zod schemas, jobs, bus events, rootMounts |
| server/index.ts | `createServer()`: setup/teardown, jobs, calendar+subscription routes, DAV mounts, debounce |
| server/migrations.ts | migrations 1-5 (tables below) |
| server/routes-events.ts | event routes; `updateEvent`/`removeEvent` (scope logic), `requireWritable`, `AfterWrite` |
| server/events-repo.ts | `upsertEvent`/`deleteEvent`/`eventRows`, etag, change log, `StoredEvent` |
| server/ical.ts | ICS parse/build (`readResource`, `toVEvent`, overrides/exdate/truncate), `checkRule`, `splitFeed`, limits |
| server/zones.ts | wall/UTC conversion, IANA offsets, generated VTIMEZONE via Intl, Windows zone names |
| server/recurrence.ts | `expand`/`expandChunked`, `seriesEnd`, `seriesIntersects`, `cachedResource`, `skipAhead` |
| server/dto.ts | zod DTOs/bodies (`OccurrenceDto`, `CreateBody`, `UpdateBody`, `DeleteFields`, `EventsQuery`), `occurrencesFor[Async]`, `rowsInRange` |
| server/calendars.ts | calendar rows, access/share rules, Personal bootstrap, CRUD |
| server/subscriptions.ts | `NewSubscription`, `importFeed`, `refreshSubscription`, failure notify |
| server/derive.ts | `reconcile`: commands -> `m_calendar_derived`/`m_calendar_reminders` + bus requests |
| server/reminders.ts | `fireReminders`, `announce`, `publishViews`, `buildSnapshot`, `createViews` |
| server/chores.ts | optional virtual "Chores" calendar from `todo.day.summary` |
| server/commands/parse.ts | tokenizer: `locateCommands`, `parseCommands`, `displayTitle`, `eventMarkers` |
| server/commands/{registry,types}.ts | plugin list (`commands`), `CommandPlugin`/`Derived`/`durationMs`/`isoMinus` |
| server/commands/{mention,shopping,chore,remind,prep,countdown,pin,wled,flags}.ts | one plugin each |
| server/caldav/router.ts | `handleDav`: auth check, method switch, error mapping |
| server/caldav/paths.ts | `parsePath`, hrefs, `Ctx`/`DavDeps`, `calendarFor`, `listEvents`, `getEvent`, `visibleTo` |
| server/caldav/{propfind,props,report,sync,resource,xml}.ts | PROPFIND; property values; REPORT (multiget/query); sync-collection; GET/PUT/DELETE; XML parse/build |
| server `GET /dated` | view route: `host.query('dated.items', range, {as: caller})` -> `{items, failed}` for the page |
| client/index.ts | `defineClient({manifest, Tile, Detail, page: Page})` |
| client/Page.svelte | Full page at `?p=calendar`: wraps `Detail` with page extras (users, `call`, `rev`) |
| client/{Filters,AddMenu}.svelte | Filter by kind (events/todos/meals) and user (incl. "External"); "Add" menu: Event, Todo (day list), Meal (links to recipes planner with the date) |
| client/Tile.svelte | tile: today + next (snapshot-only), create button |
| client/Detail.svelte | views switcher, filter, editor/scope/conflict dialogs, drag move/resize |
| client/{Agenda,Day,Week,Month,TimeGrid,Editor,RepeatPicker}.svelte | views, editor form, repeat picker |
| client/store.svelte.ts | `CalendarStore` (api calls, request seq), `conflictOf`, `inputOf`, `seriesInput` |
| client/format.ts | wall-clock/day helpers (`wallOf`, `groupByDay`, `monthGrid`, `movedTimes`, `PX_PER_MIN=0.8`) |
| fixtures/*.ics, tile.json, detail.json | feed/recurrence samples; contract-suite snapshot/detail fixtures |
| tests/ | vitest, root: server, recurrence, rrule guard, commands, client |
| tests/caldav/ | CalDAV suites + XML request fixtures (ios/davx5/thunderbird) + `clients.md` manual checklist (unverified) |
| ../../patches/ical.js@2.2.1.patch | pnpm patch (`pnpm-workspace.yaml: patchedDependencies`) |

## Interfaces

### Settings / config (manifest.ts)
- Instance `settings`: `calendarIds: string[]` (empty = all visible), `defaultView agenda|day|week|month`, `weekStart mon|sun`, `daysAhead 1..14` (default 3).
- Module `config`: `defaultReminderMin 0..10080` (0 = none), `deriveHorizonDays 1..365` (14).
- Store keys: `showChores` (true enables virtual Chores calendar; set elsewhere, only read here), `reconcilePending` (bool, survives restart), `started` (map key->ms, announced `event.started`, pruned after 1 day), `subscription-failed:<calendarId>` ({at,message}). No secrets.

### HTTP routes (all under module prefix; level = declared route level)
| method path | level | notes |
|---|---|---|
| GET /calendars | view | visible calendars as `CalendarDto` (+ virtual `chores` if enabled); ensures Personal |
| POST /calendars | edit | `{name<=80,color #rrggbb}` |
| PATCH /calendars/:id | edit | owner only (403 if only visible, 404 stranger) |
| DELETE /calendars/:id | edit | owner; deletes events/changes/shares (NOT derived/reminders rows) |
| PUT /calendars/:id/shares | edit | `{shares:[{userId,level}]<=100}` replaces whole list; owner check before user-exists check; subscription may not get `edit` |
| POST /subscriptions | edit | `{name,url(webcal->https),color}`; imports at once |
| DELETE /subscriptions/:id | edit | only `kind=subscription` |
| GET /events?from&to&calendarIds | view | `{events: OccurrenceDto[]}`; range cap 400 d, 2000 occurrences |
| POST /events | edit | `CreateBody` -> `{uid, etag}` |
| PUT /events/:uid | edit | `UpdateBody` (+`calendarId, etag, scope all\|this\|future, occurrenceStart`) -> `{uid, etag, splitUid?}` |
| POST /events/:uid/delete | edit | client delete path (ModuleApi.delete cannot carry body) |
| DELETE /events/:uid | edit | same fields in body or query |
| raw /dav, /.well-known/caldav | per `rootMounts` auth `appPassword` | `handleDav` |
- Errors: stale etag -> `DashError('conflict')` (409) with `details {etag, event}`; not visible/stranger -> `not_found`; read-only/subscription -> `forbidden`; bad input -> `invalid`.
- Write right = `effectiveRight(level, accessLevel)` = min(module level, calendar access); owner/edit=edit.

### CalDAV (server/caldav)
- Paths: `/dav/`, `/dav/principals/<handle>/`, `/dav/calendars/<handle>/`, `.../<calId>/`, `.../<calId>/<uid>.ics`. Only the caller's own handle ("ownOnly"); others 404.
- Methods: OPTIONS (`DAV: 1, 3, calendar-access`), PROPFIND (Depth 0/1; infinity -> 403 propfind-finite-depth), REPORT (calendar-multiget, calendar-query w/ time-range, sync-collection), GET/HEAD/PUT/DELETE on `.ics`. No MKCALENDAR/PROPPATCH (405). `.well-known/caldav` -> 301 `/dav/`.
- Sync token `https://dashboard.invalid/<calId>/sync/<seq>` (= `m_calendar_calendars.sync_seq`); invalid/trimmed -> 403 `valid-sync-token`.
- PUT: max 256 KB (`MAX_RESOURCE_BYTES`), strict UTF-8, UID must equal resource name, no `If-Match` => must-not-exist, conflicts -> 412, 201 new / 204 replace, `ETag` header.
- Chores calendar never offered over DAV.

### Bus
- Publishes (manifest `publishes`): `calendar.event.changed` `{uid, calendarId, kind created|updated|deleted}`; `calendar.event.upcoming` `{uid,title,start,minutesUntil,userIds}` (thresholds 60/30/15/5/0 min inside 120 min window); `calendar.event.started` `{uid,title,start,tags,userIds}`; `calendar.day.summary` `{userId,date,events:[{uid,title,start,end,allDay,tags}]}` (only when changed; empty only clears non-empty); `basket.add.request`, `basket.remove.request`, `todo.create.request`, `todo.remove.request`, `wled.apply.request`, `pin.request`, `countdown.request` (derived).
- Subscribes: `todo.day.summary` -> `recordSummary` (chores list only, 60-day retention); `query.changed` (`dated.items`) -> module-wide push `{datedChangedAt}` so open pages refetch. Manifest also lists `todo.changed` but no handler.
- Outbound: `{kind:'publicUrl'}` via `host.http.fetch` (`FETCH`: as text, ttl 3000 s, 5 MB).

### Jobs (manifest, `mode: 'always'`, per module)
`reminders` 30 s (fireReminders -> announce -> publishViews); `derive` 300 s (`refresh` = reconcile + publishViews); `subscriptions` 3600 s (sequential refresh, abort-aware).

### DB tables (migrations)
| id | table | key |
|---|---|---|
| 1 | `m_calendar_calendars` (owner_id,name,color,kind local\|subscription,source_url,sync_seq) | id |
| 1 | `m_calendar_shares` (calendar_id,user_id,level) | (calendar_id,user_id) |
| 1 | `m_calendar_personal` (user_id,calendar_id): once-only Personal marker | user_id |
| 2 | `m_calendar_events`: one row per component (master `recurrence_id=''` + overrides), all hold full `ics`; cols etag,summary,description,location,dtstart_utc,dtend_utc,all_day,tzid,has_rrule,until_utc,tags,mentions,is_private,creator_id,modified_at | (calendar_id,uid,recurrence_id) |
| 2 | `m_calendar_changes` (calendar_id,seq,uid,deleted,at; 4: shared_before,creator_id) | (calendar_id,seq) |
| 3 | `m_calendar_derived` (source_key,calendar_id,uid,occurrence,kind,payload_hash,remove_json) | source_key |
| 3 | `m_calendar_reminders` (source_key,...,fire_at,user_ids,title,action_json,fired) | source_key |
| 5 | `m_calendar_chores` (user_id,date,items_json) | (user_id,date) |
- Never edit shipped migrations; append id 6+.

### Snapshot (`reminders.ts:Snapshot`) and client
- Snapshot `{date, today: OccurrenceLite[], next (<=8), calendars:[{id,name,color}]}` built per instance from the owner's view; private events excluded. Pushed via `createSnapshotPusher` (`Views.pusher`).
- `OccurrenceDto` fields: uid, calendarId, etag, recurrenceId (null=single), title, displayTitle (bang tokens stripped), description, location, start/end (wall in timeZone; all-day dates, end exclusive), startUtc/endUtc, allDay, timeZone, rrule, seriesStart/End, tags, mentions, color, editable.
- Client: `Tile`, `Detail` (via `defineClient`). Detail reads `params` (`view`, `date`, event id via `dp.event`; reminder notification url `/?d=<inst>&dp.event=<uid>`). i18n keys `m.calendar.*` (e.g. `scope.*`, `conflict.*`, `saveFailed`, `loadFailed`); notification keys `calendar.reminder.title|in|now`, `calendar.subscription.failed`. Mutating elements carry `data-edit`.

## Full page and dated items

- Manifest: `page { order: 10 }`, `queries: ['dated.items']`, subscribes `query.changed`. Deep links: `?p=calendar&pp.view=day|week|month|agenda&pp.date=YYYY-MM-DD`; Week shows three days under 640 px.
- `GET /dated?from&to` asks `dated.items` as the caller; the store keeps `dated`/`datedFailed` and the grids draw them among events with `CalendarItem` + `UserChip`. Failed providers show a notice naming them (`module.<id>.name`).
- Live refetch: `query.changed(dated.items)` -> `host.push(null, {datedChangedAt})` -> Detail refetches on `page.rev`.
- Ticking: `toggleUrl` of the item is POSTed via `page.call`; the provider (todo) enforces its own permission; optimistic `store.setDone`, then reload.
- Who added what: events carry `creatorId` on the wire (`GET /events`); items use `createdBy`. User filter: no author counts as External. Month shows compact chips.
- `#shopping` now publishes `basket.add.request {sourceKey,name,qty:null,unit:null,note:null,createdBy}` / `basket.remove.request` instead of the todo requests.

## Flow

1. Web write: route -> `requireWritable` -> `toVEvent`/`updateEvent` (one DB transaction) -> `upsertEvent` (rows + change log + `sync_seq`) -> `afterWrite`: publish `calendar.event.changed` per change, then `refresh(host, targeted)` = `reconcile` + `publishViews`, awaited before replying.
2. CalDAV write: `put`/`remove` commit, then `deferredAfterWrite`: publish `changed`, mark `dirty` map, store `reconcilePending`, debounce 500 ms (max wait 5 s) -> `flush` -> `refresh`; reply is not delayed. `setup` re-runs a full refresh if `reconcilePending` was left true.
3. Update scopes (`updateEvent`): non-recurring => always `all`; `this` = `withOverride` (RECURRENCE-ID row); `future` = `truncatedBefore` (UNTIL) + new series `splitUid` (`newUid`); `future` at first instance => `all`; `all` keeps overrides only if start, allDay, zone and normalized RRULE unchanged (`withOverridesOf`). Delete: `all`=`deleteEvent`, `this`=`withExdate`, `future`=`truncatedBefore`.
4. Read range: `occurrencesFor` -> `visibleCalendars` -> `rowsInRange` (SQL prefilter on dtstart_utc/until_utc, 1 day slack) -> `expand` (cached parse per etag+toYear; masters iterated with ical.js `RecurExpansion`, overridden keys skipped, overrides added, cancelled dropped) -> `isHiddenFrom` private filter -> `toOccurrenceDto`.
5. Derive: `desiredItems` (local calendars only; occurrences in [now-1d, now+horizon]) -> per occurrence `deriveOccurrence` runs each matching command plugin -> `reconcile` diffs by `payload_hash` against `m_calendar_derived`; bookkeeping committed in a transaction BEFORE `host.bus.publish`; vanished items publish stored `remove_json` unless aged out (`occurrence < now-1d`). Reminders upserted into `m_calendar_reminders` (moved fire_at resets `fired`).
6. Reminders job: `fireReminders` marks due rows fired first (transaction), drops those >6 h late (`MISSED_AFTER_MS`), publishes `action_json` event or `host.notify` (dedupeKey = source_key); then `announce`; then `publishViews`.
7. Subscription refresh: `host.http.fetch` -> `importFeed` (`splitFeed` -> one transaction: delete vanished uids, `upsertEvent` rest, unchanged bytes are no-ops) -> `afterWrite`. Failure: keep old events, `host.notify` once until success (`subscription-failed:` key).
8. CalDAV sync-collection: changes since token from `m_calendar_changes` grouped by uid; gone/now-private items reported 404 only if `shared_before=1` or caller was creator.

## Invariants / gotchas

- ICS stored verbatim; etag = `"` + first 16 hex of SHA-256(ics) + `"`. Identical bytes => no rewrite, no change log, no event. `If-Match` weak prefix `W/` and a proxy-appended `-gzip`/`-zstd`/`-br` before the closing quote are stripped.
- Never write event rows outside `upsertEvent`/`deleteEvent`: they keep rows, change log, `sync_seq` and trimming (`CHANGE_LOG_LIMIT` 10 000) consistent.
- `creator_id` preserved on update; private (`CLASS:PRIVATE` or `#private`) events visible only to the creator (events list, snapshots, day summaries, CalDAV). Snapshots exclude all private events. A private resource of another user counts as existing for CalDAV PUT (412), never modified.
- Time: wall-clock strings in `timeZone` (IANA, `UTC`, or `floating`); all-day = `floating`, stored `dtstart_utc` midnight UTC; compared to window by wall clock in viewer zone. Use `host.now()`; never `Date.now()`. Server TZ UTC.
- Limits (`ical.ts`): ICS <= 1 MB, <= 1000 components/resource, EXDATE+RDATE <= 2000, RRULE COUNT <= 10 000, zone tables <= 60 years, feed <= 5000 events; FREQ SECONDLY/MINUTELY refused; HOURLY needs time of day. Expansion cap 60 000 ical.js steps/series (`MAX_STEPS`) -> `info.truncated`.
- `ResourceLimitError` (extends DashError 'invalid', `limit=true`): feed import skips that UID (logged warn), local/CalDAV writes reject. Any other parse failure in a feed aborts the whole import. Unreadable stored rows are logged and skipped in reads.
- RRULE guard + patch work together: `checkRule` refuses unsatisfiable/looping rule shapes at parse time; `patches/ical.js@2.2.1.patch` caps ical.js `RecurIterator` loops (step limits by FREQ: DAILY 11000, WEEKLY 5200, MONTHLY 1200, YEARLY 200, others 80000; ends at UNTIL; `untilYear` capped to last year+200). Without the patch a bad rule freezes the process in one `next()`. Bumping ical.js requires regenerating the patch (version in filename and `pnpm-workspace.yaml`). `rrule-guard.test.ts` uses a worker thread to detect hangs.
- `skipAhead` shifts DTSTART forward for COUNT-less HOURLY/DAILY/WEEKLY rules without BYSETPOS; use `adjust()` not `addDuration()` (wrong weekdays otherwise). Tests pass `noSkip` to compare.
- `resourceCache` (512 entries, key calendar+uid+etag+toYear): parsed resources must never be mutated by expansion; rows with empty etag are not cached.
- Derived `sourceKey`: `calendar:<uid>:<occurrence|single>:<kind>:<hash8>`; receivers (todo, pin, countdown) are idempotent by it. Commit bookkeeping before publish. Only local calendars derive. Default reminder skipped for all-day events and when `!remind` present.
- Derive runs serialized (`serial` chain); do not call `reconcile`/`publishViews` outside it.
- Tokens: sigil only after start/whitespace/opening bracket; URLs and e-mails protected; unknown `@handle` is plain text (when handles given); `#name`/`!name` letters only; args run to next token or EOL. Unknown names match no plugin.
- `deleteCalendar` leaves `m_calendar_derived`/`m_calendar_reminders` rows; `DELETE /calendars/:id` is also usable for subscription calendars (owner only).
- Personal calendar: created once per user via marker row; deleted one does not return.
- CalDAV XML: DOCTYPE/ENTITY refused, entities never expanded (`xml.ts`). CalDAV `OPTIONS` answers before user lookup; unknown user -> 403.
- Module imports only `@dash/contract`, `@dash/module-kit`, `@dash/ui`; client imports server *types* only (`store.svelte.ts`).
- Chores: virtual id `chores`, read-only, no DB row, appended to `/events` output and re-sorted.

## Tests

- Run: `pnpm --filter @dash/module-calendar test` (vitest, `vitest.config.ts`); typecheck `pnpm --filter @dash/module-calendar typecheck`.
- Helpers: `tests/api-helpers.ts` (`setup()` mock host via `createMockHostWithSetup`, fixed `NOW` 2027-01-04 Monday 08:00Z, USERS u1 dani/u2 eli/u3 fay, `as`, `personal`, `share`, `create`, `events`); `tests/helpers.ts` (`fixture(name)`, `stored(ics, uid)` for DB-free `expand`); `tests/caldav/helpers.ts`, `seed.ts`.
- `tests/dated.test.ts` (query + route), `tests/page.client.test.ts`, `tests/page.live.client.test.svelte.ts` (page, filters, live refetch).
- `server.test.ts` runs `runServerContractSuite`; `client.test.ts`/`detail.client.test.ts` use module-kit client suite and Detail rendering with `fixtures/tile.json`/`detail.json`.
- Domain suites: `recurrence*.test.ts` (incl. DST, skip-ahead), `rrule-guard.test.ts`, `ical.test.ts`, `events*.test.ts`, `calendars.test.ts`, `subscriptions.test.ts`, `reminders.test.ts`, `derive.test.ts`, `commands.*.test.ts`, `chores.test.ts`, `debt*.test.ts` (regression cases).
- `tests/caldav/*`: propfind, report, query-range, sync, resource, write-load, conflict, review1; client request XMLs in `tests/caldav/fixtures/`. Real-device checks (`clients.md`) are not done.
- No live network; subscriptions use mock `host.respond`.

## Extend here

- New command (`!foo`/`#foo`): add `server/commands/foo.ts` exporting a `CommandPlugin` (`match`, `derive` returning `Derived`; use `ctx.key(kind,arg)` for sourceKey), append to `commands` in `registry.ts`, add any new published event to manifest `publishes` (contract change goes through orchestrator), test in `tests/derive.test.ts` / `commands.parse.test.ts`; update README command list.
- New route: edit `server/routes-events.ts` or `index.ts` `routes()`; declare `level`; give body/query a zod schema in `dto.ts`; writes go through `upsertEvent` then `afterWrite`; test with `tests/api-helpers.ts`.
- New stored column: append migration id 6 in `migrations.ts` (never edit old), fill it in `upsertEvent`, add to `StoredEvent`; update `tests/helpers.ts:stored`.
- New RRULE limit: `ical.ts:checkRule` (shape) or `readEvent` (count/freq limits); throw `ResourceLimitError`; add a case to `tests/rrule-guard.test.ts`.
- New DAV method/report: add case in `caldav/router.ts` (and `ALLOW`), handler beside `report.ts`; props in `props.ts:valuesOf`; test in `tests/caldav/`.
- New view/field in UI: `client/*.svelte`, strings via `t('m.calendar.<key>', 'English')`, mutating elements `data-edit`; data via `CalendarStore`; update `fixtures/detail.json` if the shape changes.
- New setting/config: zod field in `manifest.ts` (`.meta({label})`), read in `reminders.ts:buildSnapshot` or `derive.ts:reconcile`.
