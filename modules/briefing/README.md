# Briefing (`briefing`)

One tile that sums up the user's day: greeting, next event with a countdown, events, todos and planned meals due today, a one-line weather
hint, pins for today and up to five alerts. The detail pane lists the full agenda for today and tomorrow, all due todos
and the alerts. The module never calls the network: it listens to events of other modules and asks the `dated.items` query and works with any subset
of them missing (a missing source simply leaves its section out).

## Settings

None. The greeting and which date is "today" follow the user's own time zone (`host.users()`; UTC when unknown).

## Events

| Event | Used for | Whose briefing changes |
|---|---|---|
| `calendar.day.summary` | agenda of the day (last summary only) | `userId` |
| `calendar.event.upcoming` | soonest upcoming event | each of `userIds` |
| `query.changed` | when it names `dated.items`, every briefing asks again | everyone |
| `pin.request` | pins for a date; dropped when the date has passed | each of `userIds` |
| `notification.created` | warn and critical alerts of the last 24 h (max 5) | `userId` |
| `weather.updated` | weather hint (storm > rain within 12 h > frost > hot > pollen > dry) | everyone (household data, no user in the payload) |
| `net.connectivity.changed`, `nas.health.changed` | household alerts while offline / degraded / failed | everyone |

Stored per user in `host.store` (`u:<userId>`): the last calendar summary, the soonest upcoming event, at most 20
pins and 5 alerts. Household state (weather, connectivity, NAS) is one key (`g`). A user's state is deleted when their
instance is removed, and at start for users without an instance.

## Dated items (todos, meals)

On every composition the module calls `host.query('dated.items', { from, to }, { as: userId })` for each user with a briefing. The
range runs from the start of the local day 30 days ago to the end of the local day, in the user's zone. The broker answers as
that user, so a member without a grant for a module gets none of its items. Per kind: open `todo` items of today are the due
list, open ones of earlier days are the overdue count, `meal` items of today are the meals (at most 10), `event` items are
added to the calendar agenda. An item made by someone else shows the author's name. A provider that fails or times out only
leaves its items out; nothing about it is shown. Calendar events still arrive through `calendar.day.summary`
(the calendar does not provide `dated.items`).

## Limits

- Frost and heat use the current temperature (`tempC`): the weather event carries no daily minimum or maximum.
- Household alerts (connectivity, NAS) are sent as a `kind` (`netOffline`, `nasDegraded`, `nasFailed`) with optional `vars.detail` (capped at 200 characters) and translated on the client; pins carry their `sourceKey` as `key`.
- `WEATHER_MAX_AGE_MS` (6 h) is a deliberate rule: a weather update older than that gives no hint at all, because no hint is better than a wrong one.
- The rev ignores `minutesUntil` (the client derives it from `start`); events for users without a briefing instance are dropped, nothing is stored.
- The agenda shows the date of the last `calendar.day.summary` (normally today); tomorrow appears only if a summary for
  tomorrow was the last one received.
- Reading state of notifications is not visible to the briefing: it shows warn and critical notifications of the last 24 h
  whether read or not.

## Files

- `manifest.ts`: id, tile sizes, job, events, settings, snapshot types.
- `server/compose.ts`: the pure `compose(state, now, tz)`; `server/state.ts`: state shape and bounded updates; `server/index.ts`: handlers, job, `GET /day`.
- `client/`: `Tile.svelte`, `Detail.svelte`, `format.ts`.
- `tests/`: `compose.test.ts`, `server.test.ts` (contract suite + handlers), `client.test.ts`. Run `pnpm --filter @dash/module-briefing test`.
