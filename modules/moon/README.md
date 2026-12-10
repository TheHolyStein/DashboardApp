# Moon (`moon`)

Moon phase, illumination, moonrise and moonset, and the next full and new moon. Optionally, the tides for a coast point
(next high and low water, and a seven-day sea-level curve in the detail view).

- The moon is computed on the server with `suncalc`. No network.
- Tides come from the Open-Meteo Marine API (`sea_level_height_msl`, hourly, seven days). Tide times are model estimates,
  not for navigation.

## Settings

Module config (admin):

- `home: { lat, lon }`, optional. Needed for moonrise and moonset and for the southern-hemisphere view. Without it the
  phase, illumination and next full and new moon still show. `moon.updated` is not published without a home location:
  the server contract suite (`packages/module-kit/src/suite-server.ts`, job "job survives bad upstream") fails any job that
  publishes while its config is empty, so the gate is kept until that suite is changed.

Instance settings (per tile):

- `showTides: boolean`, default `false`.
- `tidePoint: { name, lat, lon } | null`, default `null`. Tides are only fetched when `showTides` is on and a point is set.

## Jobs, events and requests

- `moon` (every 600 s, module-wide): pushes each instance's snapshot. Publishes `moon.updated` `{ phase, illumination }`
  at the first run and whenever the phase has moved by at least 0.01 (about seven hours).
- `tides` (every 10800 s, only while viewed, per instance): requests `marine-api.open-meteo.com` with a 10000 s cache
  lifetime, stores the series for the instance (`tides:<instance id>` in the module store), and pushes the snapshot.
  No request is made without a tide point.
- `GET /detail` (view level, instance-scoped): the moon values, every day of the current UTC month (phase sampled at
  12:00 UTC) and the stored tide series with its extremes.

## Snapshot

The tile reads `{ phase, illumination, name, rise, set, nextFull, nextNew, southern, tide }`. `tide` is `null` unless
tides are on for the instance; `tide.next` lists the extremes after now.

Rise and set are for the UTC calendar day: the module config has no home time zone, so the day is not the viewer's
local day. `null` means there is no moonrise (or no moonset) on that UTC day, or the moon stays up or down all day. The
detail view shows `—` for a `null`; the tile does not show rise or set.

## Phase names

Phase 0 is new, 0.25 first quarter, 0.5 full, 0.75 last quarter. Within 0.03 of one of these the phase takes that name;
between them it is waxing or waning crescent or gibbous.

## Files

- `manifest.ts`: id, tile sizes, settings, config, jobs, events, outbound host, and the exported snapshot and detail types.
- `server/moon.ts`: phase, illumination, rise and set, next full and new moon, month of phases. Pure functions.
- `server/tides.ts`: marine request and parsing, parabolic extremes, next extremes.
- `server/index.ts`: jobs, setup (drops tide data of removed instances), instance changes, the detail route.
- `client/`: `Tile.svelte`, `Detail.svelte`, `MoonDisc.svelte` (the lit part as SVG; the side flips for the southern
  hemisphere), `disc.ts` (the geometry), `labels.ts` (phase names and Intl formatting).
- `fixtures/marine.json`: a real Open-Meteo Marine response for Cuxhaven, recorded 2026-11-28 (168 hourly points,
  2026-11-28T00:00Z to 2026-12-04T23:00Z). `fixtures/tile.json`: a snapshot made by the module from that fixture.
- `tests/`: contract suites, job and route tests, `moon.test.ts` (illumination at published full and new moon instants,
  phase-name windows, next phases), `tides.test.ts` (extremes on a 12.42 h sine, marine parsing), `client.test.ts`.

Run `pnpm --filter @dash/module-moon test`.

Rules: import only `@dash/contract`, `@dash/module-kit`, `@dash/ui` and your own files; every visible string goes through
`t(key, fallback)`; time comes from `host.now()`.

## Shared pages

A shared page shows the snapshots of its instances to every viewer: the phase data, the tide point's name and its
extremes. Nothing secret is stored or sent, and the tide point is not private to the owner beyond what the snapshot
shows.
