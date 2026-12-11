import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { generate, OUT_FILE } from './gen-contract-docs.ts';

test('docs/dev/contract.md is up to date (run `pnpm gen:contract-docs`)', () => {
  expect(readFileSync(OUT_FILE, 'utf8')).toBe(generate());
});

test('the reference covers the manifest, host, server, client and every event', () => {
  const doc = generate();
  for (const needle of ['interface ModuleManifest', 'interface HostServices', 'interface ModuleServer', 'interface ModuleClient', '`time.sun`', '`countdown.request`', 'CONTRACT_VERSION']) {
    expect(doc).toContain(needle);
  }
});
