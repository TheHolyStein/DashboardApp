# Pings (`pings`)

Checks admin-configured services and devices with a `GET` every minute and shows up/down, response time and uptime.

## Config (admin)

`targets` (at most 30): `{ id, name, url, kind: 'lan' | 'public', icon, expectStatus (default 200, 0 = any status below 500), alert }`.
`lanHosts` is derived from the `lan` targets' hosts every time the config is saved (the `host.http` `lanDevice` rule reads it); do not edit it.
`lan` targets use the `lanDevice` rule, `public` ones `publicUrl`. Timeout 5 s, body capped at 64 KiB.

## Instance settings

`targetIds`: which targets the tile shows (empty = all).

## Behaviour

- A target is down after 2 consecutive failed checks; the first check that succeeds brings it back up. The count and `since` persist in `host.store` (`state:<id>`), so a restart does not alert again.
- Going down publishes `device.offline` (`{ kind: 'ping', id, name }`) and, with `alert`, notifies at level `warn`; recovery notifies at `info`.
- Samples: table `m_pings_samples(series, res, t, v)`; series `ms:<id>` (response time of successful checks) and `up:<id>` (1/0 per check). Tiers (`res`): raw 24 h, 1-minute averages 30 days, 1-hour averages 365 days; the `compact` job (hourly) rolls up and deletes.
- Routes (all `view`, instance-scoped): `GET /detail?id` (state and uptime over 24 h / 30 d), `GET /history?series&from&to` (at most 600 points; the tier is the finest one that still covers `from`).
