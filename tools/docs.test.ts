import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { REPO_ROOT } from './gen-registry.ts';

const AGENT_DOCS = path.join(REPO_ROOT, 'docs/agents');

function mdFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? mdFiles(full) : name.endsWith('.md') ? [full] : [];
  });
}

// Read from source: the repo root does not depend on @dash/contract.
const CONTRACT_VERSION = Number(/CONTRACT_VERSION = (\d+)/.exec(readFileSync(path.join(REPO_ROOT, 'packages/contract/src/ids.ts'), 'utf8'))?.[1]);

test('docs/contract-changes has an entry for the current CONTRACT_VERSION', () => {
  const numbers = readdirSync(path.join(REPO_ROOT, 'docs/contract-changes'))
    .map((f) => /^(\d{3})-.+\.md$/.exec(f)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  expect(Math.max(...numbers), 'add docs/contract-changes/<NNN>-<name>.md when bumping CONTRACT_VERSION').toBe(CONTRACT_VERSION);
});

test('docs/agents/modules has one doc per module and no others', () => {
  const docs = readdirSync(path.join(AGENT_DOCS, 'modules')).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
  const modules = readdirSync(path.join(REPO_ROOT, 'modules')).filter(
    (d) => !d.startsWith('_') && existsSync(path.join(REPO_ROOT, 'modules', d, 'manifest.ts')),
  );
  expect(docs.sort()).toEqual(modules.sort());
});

// Backticked repo paths with a file extension in agent docs must exist (placeholders, globs, `dist/` build output and trailing `:line` are skipped).
const PATH_RE = /^(?:apps|modules|packages|tools|themes|deploy|docs|e2e|config|patches|\.github)\/[\w./@-]+\.[a-z0-9]+$/i;

test('docs/agents backticked repo paths exist', () => {
  const missing: string[] = [];
  for (const file of mdFiles(AGENT_DOCS)) {
    const text = readFileSync(file, 'utf8');
    for (const [, token] of text.matchAll(/`([^`\n]+)`/g)) {
      const candidate = token!.replace(/:\d+(-\d+)?$/, '');
      if (PATH_RE.test(candidate) && !candidate.includes('/dist/') && !existsSync(path.join(REPO_ROOT, candidate))) {
        missing.push(`${path.relative(REPO_ROOT, file)}: ${candidate}`);
      }
    }
  }
  expect(missing).toEqual([]);
});

test('docs/agents relative markdown links resolve', () => {
  const broken: string[] = [];
  for (const file of mdFiles(AGENT_DOCS)) {
    for (const [, target] of readFileSync(file, 'utf8').matchAll(/\]\(([^)#\s]+\.md)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(target!)) continue;
      if (!existsSync(path.resolve(path.dirname(file), target!))) broken.push(`${path.relative(REPO_ROOT, file)}: ${target}`);
    }
  }
  expect(broken).toEqual([]);
});
