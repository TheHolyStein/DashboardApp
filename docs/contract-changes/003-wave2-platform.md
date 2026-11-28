# Contract change 003: v3, wave-2 platform fixes

`CONTRACT_VERSION` 2 to 3. Mostly additive; `HostServices.paths` is a required member, so code that builds a `HostServices` by hand must add it (the module-kit mock does). Format per change: problem / change / who is affected / migration.

## Manifest (`@dash/contract`)

### G1. `manifest.secrets`
- Problem: nothing in the settings UI wrote module secrets. The generic `secret` widget stored its value in `module_state.config` as plaintext, and the admin config route returned it.
- Change: `ModuleManifest.secrets?: ReadonlyArray<{ name: string; label: string }>`; names match `SECRET_NAME_RE` (`/^[A-Za-z][A-Za-z0-9._-]{0,63}$/`). Admin-only routes `GET /api/admin/modules/:id/secrets` (`[{ name, label, set }]`, never a value), `PUT .../secrets/:name` (`{ value }`) and `DELETE .../secrets/:name` write the same store `host.secrets` reads. Only declared names are accepted. Config fields with `widget: 'secret'` are declared implicitly (name = dotted config path, e.g. `auth.token`); they are removed from the config on save and from GET config, and legacy plaintext values are moved to `host.secrets` at startup. Make such fields optional in the schema. The admin list gains `hasSecrets`; `hasConfig` is false when the config has only secret, hidden and `lanHosts` fields.
- Affected: modules that read `host.secrets.get(name)` (nas: `password`, `community`).
- Migration: add `secrets: [{ name: 'password', label: 'Password' }]` to the manifest.

### G2. `widget: 'secret'` is rejected in instance settings and in lists
- Problem: instance settings are stored in plaintext and sent to every viewer of a shared page.
- Change: `validateManifest` walks the schemas and fails closed. The walker descends into every zod v4 container (object, array, tuple items and rest, union and discriminatedUnion options, intersection sides, record and map key/value, pipe in/out, transform wrappers, catch, lazy with recursion guard, optional/nullable/default/readonly) and, for a type it does not know, into every schema found in `_zod.def`. Rule: in `settings` a `secret` widget anywhere is a problem. In `config` a `secret` widget is allowed only on a plain object path (object, object, ..., field; optional/nullable/default wrappers are fine); under a union, discriminated union, intersection, record, map, tuple, array, pipe, transform, catch or lazy it is a problem, as is a path that does not match `SECRET_NAME_RE`. The loader marks such a module failed. The settings dialog also refuses to render a settings schema with the widget.
- Affected: modules using the widget in `settings` (none in the repo).
- Migration: declare the value in `manifest.secrets` and read it with `host.secrets`.

### G3. `.meta({ hidden: true })`
- Change: the generated admin/settings form omits fields marked `hidden`, and the top-level key `lanHosts` by convention (derived by `z.overwrite` from device addresses). The admin config PUT keeps the stored value of a hidden field when the submitted body omits it, so `hidden` is safe for non-derived values too.
- Migration: none; add `.meta({ hidden: true })` to other derived fields.

## Host (`HostServices`)

### G4. `host.paths.dataDir`
- Problem: server-health read `process.env.DASH_DATA_DIR` because the host had no accessor.
- Change: `HostServices.paths: { readonly dataDir: string }` (required, frozen). `createMockHost(manifest, { dataDir? })` provides `/tmp/dash-mock-data` by default.
- Affected: hand-built `HostServices` objects (tests).
- Migration: add `paths: { dataDir: '...' }`; server-health may switch to `host.paths.dataDir`.

### G5. `HttpOptions.method` accepts `'HEAD'`
- Change: `host.http.fetch(url, { method: 'HEAD' })`. No body is read, length-checked or decompressed for HEAD, 204 and 304 (the response keeps the headers of the GET it stands for, e.g. a large `Content-Length`). A HEAD stays HEAD across 301/302/303 redirects. `as: 'json'` yields `null`, `'text'` yields `''`.
- Affected: modules probing reachability or size (network).
