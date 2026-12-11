import path from 'node:path';
import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import svelteParser from 'svelte-eslint-parser';
import tseslint from 'typescript-eslint';

const tsFiles = ['**/*.ts'];
const svelteFiles = ['**/*.svelte', '**/*.svelte.ts'];

// Import-boundary element types. First match wins, so specific packages precede the generic `ui` glob.
const elements = [
  { type: 'app', pattern: 'apps/*', mode: 'folder', capture: ['name'] },
  { type: 'contract', pattern: 'packages/contract', mode: 'folder' },
  // The kit's own self-tests exercise the shipped default theme; kit runtime code may not import themes.
  { type: 'module-kit-test', pattern: 'packages/module-kit/test', mode: 'folder' },
  { type: 'module-kit', pattern: 'packages/module-kit', mode: 'folder' },
  { type: 'ui', pattern: 'packages/*', mode: 'folder' },
  { type: 'module', pattern: 'modules/*', mode: 'folder', capture: ['id'] },
  // Test fixture standing in for a file of module "aaa" (see tools/boundaries.test.ts).
  {
    type: 'module',
    pattern: 'tools/lint-fixtures/bad-module-import.ts',
    mode: 'full',
    capture: [],
  },
  // Theme test files may use the kit's theme suite (`@dash/module-kit/theme`); theme runtime files may not.
  // Listed before `theme` because the first match wins.
  { type: 'theme-test', pattern: 'themes/*/tests', mode: 'folder', capture: ['id'] },
  { type: 'theme-test', pattern: 'themes/*/vitest.config.ts', mode: 'full', capture: ['id'] },
  // Test fixtures standing in for a theme runtime file and a theme test file of theme "aaa".
  {
    type: 'theme',
    pattern: 'tools/lint-fixtures/bad-theme-kit-import.ts',
    mode: 'full',
    capture: [],
  },
  {
    type: 'theme-test',
    pattern: 'tools/lint-fixtures/ok-theme-test-kit-import.ts',
    mode: 'full',
    capture: [],
  },
  { type: 'theme', pattern: 'themes/*', mode: 'folder', capture: ['id'] },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.data/**',
      '**/.svelte-kit/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '.superpowers/**',
      '.claude/**',
      '**/generated/**',
      'tools/templates/**',
    ],
  },
  js.configs.recommended,
  {
    files: tsFiles,
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['tools/lint-fixtures/*.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  ...svelte.configs['flat/recommended'],
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parser: svelteParser,
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.svelte'] },
      globals: { ...globals.browser },
    },
    // The base rule reports parameter names inside function type signatures; the typescript-eslint rule knows types.
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: { 'no-unused-vars': 'off', '@typescript-eslint/no-unused-vars': 'error' },
  },
  {
    files: [...tsFiles, ...svelteFiles],
    plugins: { boundaries },
    settings: {
      'boundaries/elements': elements,
      'import/resolver': {
        typescript: { alwaysTryTypes: true },
        [path.resolve(import.meta.dirname, 'tools/fixture-resolver.cjs')]: {},
      },
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          rules: [
            {
              from: { type: 'app' },
              allow: { to: { type: ['app', 'contract', 'module-kit', 'ui', 'module', 'theme'] } },
            },
            { from: { type: 'contract' }, allow: { to: { type: 'contract' } } },
            { from: { type: 'module-kit' }, allow: { to: { type: ['module-kit', 'contract'] } } },
            {
              from: { type: 'module-kit-test' },
              allow: { to: { type: ['module-kit', 'module-kit-test', 'contract', 'ui', 'theme'] } },
            },
            { from: { type: 'ui' }, allow: { to: { type: ['ui', 'contract'] } } },
            {
              from: { type: 'module' },
              allow: [
                { to: { type: ['contract', 'module-kit', 'ui'] } },
                { to: { type: 'module', captured: { id: '{{from.captured.id}}' } } },
              ],
            },
            {
              from: { type: 'theme' },
              allow: [
                { to: { type: ['contract', 'ui'] } },
                { to: { type: 'theme', captured: { id: '{{from.captured.id}}' } } },
              ],
            },
            {
              from: { type: 'theme-test' },
              allow: [
                { to: { type: ['contract', 'ui', 'module-kit'] } },
                { to: { type: 'theme', captured: { id: '{{from.captured.id}}' } } },
              ],
            },
          ],
        },
      ],
    },
  },
  {
    // F-2: modules reach the network only through host.http (SSRF guard) and never spawn processes.
    files: ['modules/**/*.ts', 'modules/**/*.svelte'],
    ignores: ['modules/*/tests/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map((name) => ({
          name,
          message: 'use host.http.fetch (guarded outbound client)',
        })),
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'http', 'https', 'http2', 'tls', 'dgram', 'net', 'child_process', 'worker_threads', 'vm', 'undici',
                'node:http', 'node:https', 'node:http2', 'node:tls', 'node:dgram', 'node:net',
                'node:child_process', 'node:worker_threads', 'node:vm',
              ],
              message: 'modules use host.http.fetch; raw network and process APIs are not allowed',
            },
          ],
        },
      ],
    },
  },
  {
    // Reviewed exceptions: gateway/DNS probe, LAN scan helper and its unix-socket client.
    files: [
      'modules/network/server/sys.ts',
      'modules/network/server/netscan-client.ts',
      'modules/network/helper/**/*.ts',
      'modules/wled/server/netscan.ts',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['modules/*/server/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        // Any reference to Date.now (call, alias, callback), not only a literal call; also Date['now'].
        {
          selector: "MemberExpression[object.name='Date'][property.name='now']",
          message: 'use host.now()',
        },
        {
          selector: "MemberExpression[object.name='Date'][property.value='now']",
          message: 'use host.now()',
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'use host.now()',
        },
        { selector: "CallExpression[callee.name='Date']", message: 'use host.now()' },
        // Reaching Date through globalThis sidesteps the selectors above.
        {
          selector: "MemberExpression[object.name='globalThis'][property.name='Date']",
          message: 'use host.now()',
        },
      ],
    },
  },
);
