# Contract change requests from the `nas` module

Nothing here is implemented in `packages/contract` or `apps/server`; the module works around both until they are approved.

## 1. `host.snmp.get` / `host.snmp.walk` (needed by the SNMP fallback adapter)

`host.http` is HTTP only. The Synology MIBs (system status `1.3.6.1.4.1.6574.1`, disks `.2`, RAID `.3`) and the
HOST-RESOURCES storage table are read over UDP 161.

Proposed addition to `HostServices`:

```ts
export interface SnmpTarget {
  rule: 'lanDevice';      // the host must be listed in the module config `lanHosts`, like host.http
  host: string;
  port?: number;          // default 161
  community: string;      // SNMP v2c; v3 credentials would be a later, separate field
}
export interface SnmpVarbind { oid: string; value: string | number }
export interface HostSnmp {
  get(target: SnmpTarget, oids: string[]): Promise<SnmpVarbind[]>;          // <= 32 oids
  walk(target: SnmpTarget, rootOid: string): Promise<SnmpVarbind[]>;        // <= 2000 rows, 10 s timeout
}
// HostServices.snmp: HostSnmp
```

Rules the host should enforce, mirroring `host.http`: only UDP 161 (or the given port) to a `lanHosts` address; private
ranges only; per-call timeout and row cap; failures as `DashError('upstream')`; no community string in logs.
`ModuleManifest.outbound` would need a matching `{ kind: 'lanSnmp' }` (or reuse `lanDevice`).

Status: `modules/nas/server/snmp.ts` is written and tested against this interface (`HostSnmp`) but not wired in.
Selecting the `snmp` adapter shows the setup hint "SNMP adapter pending".

## 2. TLS options for `host.http` with `rule: 'lanDevice'` (needed by `allowSelfSigned`)

`HttpOptions` has no TLS option, and a NAS usually has a self-signed certificate. Proposed:

```ts
interface HttpOptions {
  // ...
  /** lanDevice only: accept this certificate (SHA-256 fingerprint, hex) instead of a CA chain. */
  pinnedCertSha256?: string;
}
// plus a way to learn the fingerprint on first contact, e.g. an error whose `details` carry the presented fingerprint
// (DashError('upstream', 'untrusted certificate', { sha256 })), which the module stores and sends on later calls.
```

Until then `allowSelfSigned: true` makes the module report the setup hint "self-signed certificates are not supported
yet". It never disables certificate checks. Use a NAS certificate from a trusted CA (for example Let's Encrypt via DSM) or plain HTTP on a trusted LAN.

## 3. Secrets (question, not a change)

The module reads `host.secrets.get('password')` (DSM) and `host.secrets.get('community')` (SNMP). Nothing in the
settings UI writes module secrets yet (a `secret` widget exists, but its value is stored in the config, not in
`host.secrets`). An admin route or form path that writes `host.secrets.set` for a module is needed.
