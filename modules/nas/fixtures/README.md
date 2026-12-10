# NAS fixtures

Unverified against real device.

These are sample responses in the published Synology DSM Web API shape, written from the public API
documentation and community recordings (DSM 7.x, DS920+ style). They have not been recorded from the owner's NAS.
When the model is known, record real responses (with serials and IDs scrubbed) and replace these files;
the tests assert the exact mapping, so a changed field name shows up immediately.

- `dsm-info-api.json`: `SYNO.API.Info` query (API paths and version ranges).
- `dsm-auth.json`: `SYNO.API.Auth` login answer (the sid is a fake value).
- `dsm-storage.json`: `SYNO.Storage.CGI.Storage` `load_info`.
- `dsm-info.json`: `SYNO.Core.System` `info`.
- `dsm-utilization.json`: `SYNO.Core.System.Utilization` `get` (not mapped into `NasReading`; kept for a later CPU/RAM view).
- `snmp-walk.json`: SNMP varbinds as `host.snmp.walk` would return them (Synology MIB 6574 and HOST-RESOURCES).
- `tile.json`: a module snapshot as the tile receives it.
- `detail.json`: the `GET /detail` answer.
