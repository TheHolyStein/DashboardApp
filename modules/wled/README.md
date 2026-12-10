# Lights (`wled`)

Switch, dim and colour WLED boards and groups of boards, pick effects and apply dashboard scenes. Shared scope, several
instances, levels `view` and `edit` (every mutating route is `edit`). Boards are polled over plain HTTP (`/json/state`,
`/json/info`) through `host.http` with the `lanDevice` rule; there is no WebSocket and no extra dependency.

## Configuration

Module config (admin, generated form): `boards` (`id`, `name`, `host`, `icon`), `groups` (`id`, `name`, `icon`,
`boardIds`), `presets` (dashboard scenes: `id`, `name`, `state` with `on`, `bri`, `color`, `fx`, `ps`).
`lanHosts` is derived from the board addresses by the config schema on every save (the server reads that key for the
`lanDevice` rule); never edit it. Ids are unique across boards and groups; `all` is reserved.

Instance settings: `targets` (board or group ids shown as buttons; empty = every group, then every board) and
`showBrightness`.

## Server

- `poll` (15 s, when viewed) and `presence` (120 s, always) read every board in parallel (2 s timeout) and push one
  module-wide snapshot `{ boards, groups }`. A board failing 3 polls in a row is offline: one `device.offline` event and
  one `warn` notification (`dedupeKey` per board) per outage; the first good poll clears it.
- Effect and palette name lists are cached per board for 24 h in the module store.
- Routes: `GET /state`, `GET /presets`, `GET /boards/:id/effects`, `GET /boards/:id/presets` (view);
  `POST /apply` `{ target, patch | presetId }`, `POST /discover` (edit; discover is admin only).
- `wled.apply.request`: `target` is a board id, group id or `all`; `preset` matches a scene by id or name (any case);
  `effect` is matched by name per board; `flash: true` shows white at full brightness for 2 s, then restores what the
  board last showed. Unknown target or scene: warning log and a notification to the admins.
- `POST /discover` asks the netscan helper (`/run/dashboard/netscan.sock`, owned by the network module) for
  `_wled._tcp` hosts; without the socket it answers `{ hosts: [], unavailable: true }`.

## Client

Tile: one toggle per target (lit: all / some / none, offline badge), optional brightness sliders. Detail: scenes,
groups and boards with power, brightness, colour wheel, searchable effects and the board's own presets. Changes show at
once and are reconciled by the next snapshot; sliders and the wheel send one request 150 ms after the last movement.
Settings: pick the tile's targets; admins can search the network for boards (addresses are entered in the module config).
