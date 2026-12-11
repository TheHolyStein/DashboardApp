# Dependency licences

Allowed set (CLAUDE.md global constraint): MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, MPL-2.0, BlueOak-1.0.0.
Check with `pnpm -r licenses list --prod`.

## Accepted exceptions (owner ruling F-4, 2026-12-11)

| Package | Licence | Why accepted |
|---|---|---|
| `@img/sharp-libvips-*` (prebuilt libvips loaded by `sharp`) | LGPL-3.0-or-later | Dynamically loaded shared library, unmodified and replaceable; we ship no modified copy. Private home deployment, not redistributed. |
| `glob`, `minimatch`, `lru-cache`, `minipass`, `path-scurry`, `@isaacs/nonrecursive-glob-match` | BlueOak-1.0.0 | Permissive, equivalent to MIT. Added to the allowed set. |
| `suncalc` (used by `modules/moon`) | metadata missing; BSD-2-Clause upstream | The upstream repository's LICENSE is BSD-2-Clause; only the `package.json` field is absent. |

A new dependency outside the allowed set needs a new row here with an owner ruling.

## Open follow-up

`@testing-library/svelte` is a runtime `dependency` of `packages/module-kit` and pulls `vite`/`terser` into the prod graph; moving it to `devDependencies` is optional housekeeping (no licence impact).
