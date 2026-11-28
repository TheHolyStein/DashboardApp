# NAS (`nas`)

Health, storage usage and disk status of a Synology NAS, polled over the DSM Web API (read-only).

- Tile: health badge, usage bar, temperature; at two rows or more also free space and the disks.
- Detail: system info, volumes with RAID type and usage history, disk table (status, SMART, temperature, bad sectors).
- Events: publishes `nas.health.changed` on a status change, `todo.create.request` when a disk starts failing
  (`sourceKey` `nas:disk:<id>:replace`, list `deadline`), `device.offline` after three failed reads in a row.
- Jobs: `health` (5 min), `usage` (15 min, also records history), `compact` (hourly roll-up: raw 24 h, 1-minute averages 30 days, 1-hour averages 365 days).
- Routes (all `view`): `GET /detail`, `GET /history?series&from&to` (at most 600 points). Series: `used:<volume>`, `temp:system`, `temp:<disk>`.

## Setup

1. In DSM create a user (for example `dash-ro`) that is **not** in the administrators group, has no shared-folder access,
   and is allowed to use the DSM application. Give it a strong password. Reading storage and system info needs only that.
   If DSM refuses the account, add it to the `users` group only; never use an admin account.
2. Module config: NAS address (`address`; `lanHosts` is derived from it), port (5001 for HTTPS, 5000 for HTTP), `https`, account.
3. The password is read from the module secret `password` (SNMP: `community`). It is never part of the config, a snapshot or a log.
   See `CONTRACT-REQUEST.md` for the open question of how the settings UI stores module secrets.

Certificates: the host cannot pin or skip verification for one device yet, so `allowSelfSigned: true` is reported as a setup
error instead of silently turning checks off. Use a certificate from a trusted CA, or plain HTTP on a trusted LAN.

SNMP: `server/snmp.ts` is written against the proposed `host.snmp` and covered by tests, but is not wired in. Selecting
the `snmp` adapter shows "SNMP adapter pending". See `CONTRACT-REQUEST.md`.

## Files

- `manifest.ts`: id, tile sizes, jobs, events, config.
- `server/`: `adapter.ts` (types), `dsm.ts`, `snmp.ts`, `health.ts` (status rules, snapshot), `samples.ts` (time series), `index.ts`.
- `client/`: `Tile.svelte`, `Detail.svelte`, `DiskRow.svelte`, `format.ts`.
- `fixtures/`: sample responses, "unverified against real device" (see `fixtures/README.md`).
