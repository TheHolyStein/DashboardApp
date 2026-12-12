import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

test('a module importing another module is a lint error', async () => {
  const eslint = new ESLint();
  const [res] = await eslint.lintFiles(['tools/lint-fixtures/bad-module-import.ts']);
  expect(res!.messages.some((m) => m.ruleId === 'boundaries/dependencies')).toBe(true);
});

test('a theme runtime file importing the module kit is a lint error', async () => {
  const eslint = new ESLint();
  const [res] = await eslint.lintFiles(['tools/lint-fixtures/bad-theme-kit-import.ts']);
  expect(res!.messages.some((m) => m.ruleId === 'boundaries/dependencies')).toBe(true);
});

test('a theme test file importing the module kit is allowed', async () => {
  const eslint = new ESLint();
  const [res] = await eslint.lintFiles(['tools/lint-fixtures/ok-theme-test-kit-import.ts']);
  expect(res!.messages.filter((m) => m.ruleId === 'boundaries/dependencies')).toEqual([]);
});

test('a function type parameter name in a .svelte script is not flagged as unused', async () => {
  const eslint = new ESLint();
  const [res] = await eslint.lintFiles(['tools/lint-fixtures/svelte-type-signature.svelte']);
  expect(res!.messages.filter((m) => m.ruleId?.includes('no-unused-vars'))).toEqual([]);
});

async function lintServerText(code: string): Promise<string[]> {
  const eslint = new ESLint();
  const [res] = await eslint.lintText(code, { filePath: 'modules/clock/server/index.ts' });
  return res!.messages.filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message);
}

test.each([
  'export const a = Date.now();',
  "export const a = Date['now']();",
  'export const f = Date.now;',
  'export const a = new Date();',
  'export const a = Date();',
  'export const a = new globalThis.Date();',
])('module server code may not read the clock directly: %s', async (code) => {
  expect((await lintServerText(code)).some((m) => m.startsWith('use host.now()'))).toBe(true);
});

test('new Date(value) is allowed in module server code', async () => {
  expect(await lintServerText('export const a = new Date(0);')).toEqual([]);
});

async function lintRules(code: string, filePath: string): Promise<string[]> {
  const eslint = new ESLint();
  const [res] = await eslint.lintText(code, { filePath });
  return res!.messages
    .filter((m) => m.ruleId === 'no-restricted-globals' || m.ruleId === 'no-restricted-imports')
    .map((m) => m.ruleId!);
}

test.each([
  ["export const r = () => fetch('http://x');", 'no-restricted-globals'],
  ['export const s = new WebSocket("ws://x");', 'no-restricted-globals'],
  ["import http from 'node:http';\nexport const h = http;", 'no-restricted-imports'],
  ["import https from 'https';\nexport const h = https;", 'no-restricted-imports'],
  ["import { request } from 'undici';\nexport const r = request;", 'no-restricted-imports'],
  ["import net from 'node:net';\nexport const n = net;", 'no-restricted-imports'],
  ["import { execFile } from 'node:child_process';\nexport const e = execFile;", 'no-restricted-imports'],
])('module code may not use raw network/process APIs (F-2): %s', async (code, rule) => {
  expect(await lintRules(code, 'modules/clock/server/index.ts')).toContain(rule);
});

test('host.http.fetch is not flagged', async () => {
  expect(
    await lintRules('export const r = (host: { http: { fetch(u: string): unknown } }) => host.http.fetch("https://x");', 'modules/clock/server/index.ts'),
  ).toEqual([]);
});

test('the reviewed network files keep their node:net exception', async () => {
  const code = "import net from 'node:net';\nexport const n = net;";
  expect(await lintRules(code, 'modules/network/helper/netscan.ts')).toEqual([]);
  expect(await lintRules(code, 'modules/network/server/sys.ts')).toEqual([]);
});

async function lintClientText(code: string, filePath = 'modules/clock/client/Tile.svelte'): Promise<string[]> {
  const eslint = new ESLint();
  const [res] = await eslint.lintText(code, { filePath });
  return res!.messages.filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message);
}

const script = (body: string): string => `<script lang="ts">\n${body}\n</script>\n`;

test.each([
  "export const f = (api: A) => api.get('/view?tz=UTC');",
  'export const f = (api: A, id: string) => api.delete(`/items/${id}?force=1`);',
  "export const f = (api: A) => api.post('/x?y=1', {});",
  "export class S { api!: A; f() { return this.api.get('/view?tz=UTC'); } }",
])('a "?" in the path given to api.* is a lint error: %s', async (body) => {
  const msgs = await lintClientText(script(`type A = { get(p: string): unknown; delete(p: string): unknown; post(p: string, b: unknown): unknown };\n${body}`));
  expect(msgs.some((m) => m.includes('2nd argument'))).toBe(true);
});

test('api.get with a query object and plain paths are fine', async () => {
  const body =
    "type A = { get(p: string, q?: object): unknown };\nexport const f = (api: A, id: string) => [api.get('/view', { tz: 'UTC' }), api.get(`/items/${id}`)];";
  expect(await lintClientText(script(body))).toEqual([]);
});
