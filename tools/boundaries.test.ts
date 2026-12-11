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
  expect(await lintServerText(code)).toContain('use host.now()');
});

test('new Date(value) is allowed in module server code', async () => {
  expect(await lintServerText('export const a = new Date(0);')).toEqual([]);
});
