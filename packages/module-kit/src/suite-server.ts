import { test } from 'vitest';
import {
  DashError,
  events,
  queries,
  type QueryName,
  validateManifest,
  type JobContext,
  type ModuleInstance,
  type ModuleServer,
} from '@dash/contract';
import { createMockHostWithSetup, createMockRouter, type MockHost } from './mock-host.js';

export interface ServerSuiteOptions {
  moduleDir: string;
  happyHttp?: (host: MockHost) => void;
  /** Non-GET routes that only change the caller's own view state, as "POST /read". */
  viewWrites?: string[];
  /** For modules that `provide` queries: seeds private items for `owner` so the suite can check `other` never receives them. */
  queryPrivacy?: { seed(host: MockHost): Promise<void>; owner: string; other: string };
}

export interface ContractCase {
  name: string;
  run: () => Promise<void>;
}

type JobFn = (ctx: JobContext) => Promise<void>;

const DAY_MS = 86_400_000;
const SENTINEL_PREFIX = 'S3CR3T-';

function fail(msg: string): never {
  throw new Error(msg);
}

function modulePrefix(id: string): string {
  return `m_${id.replace(/-/g, '_')}_`;
}

/** Removes `--` and block comments but leaves quoted text alone, so a `--` inside a string literal does not hide a later statement. */
function stripSqlComments(sql: string): string {
  let out = '';
  for (let i = 0; i < sql.length; ) {
    const c = sql.charAt(i);
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c;
      let j = i + 1;
      while (j < sql.length) {
        if (sql.charAt(j) === close) {
          if (close !== ']' && sql.charAt(j + 1) === close) j += 2; // doubled quote escapes itself
          else break;
        } else j++;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === '-' && sql.charAt(i + 1) === '-') {
      while (i < sql.length && sql.charAt(i) !== '\n') i++;
      out += ' ';
    } else if (c === '/' && sql.charAt(i + 1) === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? sql.length : end + 2;
      out += ' ';
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Table (and index/trigger/view) names a migration touches, from the DDL/DML statements it contains. */
export function migrationTargets(sql: string): string[] {
  const clean = stripSqlComments(sql);
  // Keywords match as whole words (`updated_at` is not `UPDATE d_at`, `online` is not `ON line`); the name follows after whitespace or a quote.
  const id = String.raw`(?:\s+|\s*(?=["'\`\[]))["'\`\[]?([A-Za-z_]\w*)`;
  const patterns = [
    String.raw`\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?(?:UNIQUE\s+)?(?:TABLE|INDEX|VIEW|TRIGGER|VIRTUAL\s+TABLE)\b(?:\s+IF\s+NOT\s+EXISTS\b)?` + id,
    String.raw`\bALTER\s+TABLE\b` + id,
    String.raw`\bRENAME\s+TO\b` + id, // ALTER TABLE a RENAME TO b: b is a target too
    String.raw`\bDROP\s+(?:TABLE|INDEX|VIEW|TRIGGER)\b(?:\s+IF\s+EXISTS\b)?` + id,
    String.raw`\b(?:INSERT\s+(?:OR\s+\w+\s+)?|REPLACE\s+)INTO\b` + id,
    String.raw`\bUPDATE\b(?:\s+OF\b)?(?:\s+OR\s+\w+\b)?` + id,
    String.raw`\bDELETE\s+FROM\b` + id,
    String.raw`\bON\b` + id, // CREATE INDEX ... ON <table>, triggers
  ];
  const out: string[] = [];
  for (const p of patterns) {
    for (const m of clean.matchAll(new RegExp(p, 'gi'))) {
      const name = m[1];
      if (name && !/^(CONFLICT|DELETE|UPDATE|CASCADE|SET|NULL|NO|RESTRICT|ON)$/i.test(name)) out.push(name);
    }
  }
  return out;
}

async function settle(
  p: Promise<void>,
  ms: number,
): Promise<{ kind: 'ok' } | { kind: 'err'; error: unknown } | { kind: 'timeout' }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ kind: 'timeout' }>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'timeout' }), ms);
  });
  try {
    return await Promise.race([
      p.then(
        () => ({ kind: 'ok' }) as const,
        (error: unknown) => ({ kind: 'err', error }) as const,
      ),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function describeError(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

function freshHost(server: ModuleServer): Promise<MockHost> {
  const { manifest } = server;
  return createMockHostWithSetup(server, {
    prepare: (host) => {
      const config = manifest.config.safeParse({});
      host.setConfig(config.success ? config.data : {});
      const settings = manifest.settings.safeParse({});
      const instance: ModuleInstance = {
        id: '00000000-0000-7000-8000-000000000001',
        ownerId: 'u1',
        pageId: 'p1',
        settings: settings.success ? settings.data : {},
      };
      host.setInstances([instance]);
      host.setUsers([{ id: 'u1', name: 'Test', handle: 'test' }]);
    },
  });
}

/** One entry per (job, instance) pair; module-scoped jobs run once with a null instance. */
async function jobTargets(
  server: ModuleServer,
  host: MockHost,
): Promise<Array<{ name: string; fn: JobFn; instance: ModuleInstance | null }>> {
  const instances = await host.instances();
  const out: Array<{ name: string; fn: JobFn; instance: ModuleInstance | null }> = [];
  for (const spec of server.manifest.jobs) {
    const fn = server.jobs?.[spec.name] as JobFn | undefined;
    if (!fn) continue;
    if (spec.per === 'module') out.push({ name: spec.name, fn, instance: null });
    else for (const instance of instances) out.push({ name: spec.name, fn, instance });
  }
  return out;
}

function runJob(host: MockHost, t: { fn: JobFn; instance: ModuleInstance | null }, signal: AbortSignal): Promise<void> {
  return t.fn({ host, instance: t.instance, signal });
}

type Answer = (ctx: { userId: string; now: Date }, args: unknown, host: MockHost) => Promise<unknown[]>;

function answerersOf(server: ModuleServer): Array<[QueryName, Answer]> {
  return (server.manifest.provides ?? []).map((name) => {
    const fn = server.answer?.[name] as Answer | undefined;
    if (!fn) fail(`manifest provides "${name}" but server.answer has no handler`);
    return [name, fn];
  });
}

/** The identity of answered items: `id` (dated items), `key` (shopping needs), `name` (pantry stock), else the item's JSON. Never a placeholder shared by all items. */
function itemIds(items: unknown[]): string[] {
  return items.map((i) => {
    const r = i as { id?: unknown; key?: unknown; name?: unknown };
    const id = [r.id, r.key, r.name].find((v) => typeof v === 'string' && v !== '');
    return typeof id === 'string' ? id : JSON.stringify(i);
  });
}

export function serverContractCases(server: ModuleServer, opts: ServerSuiteOptions): ContractCase[] {
  const { manifest } = server;
  const viewWrites = new Set(opts.viewWrites ?? []);
  const routeKey = (r: { method: string; path: string }): string => `${r.method} ${r.path}`;

  return [
    {
      name: 'manifest is valid',
      run: () => {
        const problems = validateManifest(manifest);
        if (problems.length > 0) fail(`manifest problems: ${problems.join('; ')}`);
        return Promise.resolve();
      },
    },
    {
      name: 'jobs match manifest',
      run: () => {
        const declared = manifest.jobs.map((j) => j.name);
        const handlers = Object.keys(server.jobs ?? {});
        const missing = declared.filter((n) => !handlers.includes(n));
        const extra = handlers.filter((n) => !declared.includes(n));
        if (missing.length > 0 || extra.length > 0) {
          fail(`jobs mismatch; missing handlers: [${missing.join(', ')}], undeclared handlers: [${extra.join(', ')}]`);
        }
        return Promise.resolve();
      },
    },
    {
      name: 'answers validate against the query result schema',
      run: async () => {
        const problems: string[] = [];
        for (const [name, answer] of answerersOf(server)) {
          const host = await createMockHostWithSetup(server);
          const now = host.now();
          const week = { from: new Date(now.getTime() - 7 * DAY_MS).toISOString(), to: new Date(now.getTime() + 7 * DAY_MS).toISOString() };
          const items = await answer({ userId: 'u1', now }, week, host);
          items.forEach((item, i) => {
            const parsed = queries[name].result.safeParse(item);
            if (!parsed.success) problems.push(`${name} item ${i}: ${parsed.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join(', ')}`);
          });
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
    {
      name: "answers do not leak another user's private items",
      run: async () => {
        const privacy = opts.queryPrivacy;
        if (!privacy) return;
        const problems: string[] = [];
        for (const [name, answer] of answerersOf(server)) {
          const host = await createMockHostWithSetup(server);
          await privacy.seed(host);
          const now = host.now();
          const week = { from: new Date(now.getTime() - 7 * DAY_MS).toISOString(), to: new Date(now.getTime() + 7 * DAY_MS).toISOString() };
          const ownerIds = new Set(itemIds(await answer({ userId: privacy.owner, now }, week, host)));
          if (ownerIds.size === 0) problems.push(`${name}: seed produced no items for owner "${privacy.owner}"`);
          const leaked = itemIds(await answer({ userId: privacy.other, now }, week, host)).filter((id) => ownerIds.has(id));
          if (leaked.length > 0) problems.push(`${name}: "${privacy.other}" received owner's items ${leaked.join(', ')}`);
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
    {
      name: 'event handlers are declared',
      run: () => {
        const subscribes: readonly string[] = manifest.subscribes;
        const bad = Object.keys(server.on ?? {}).filter((k) => !subscribes.includes(k));
        if (bad.length > 0) fail(`handlers for events not in manifest.subscribes: ${bad.join(', ')}`);
        return Promise.resolve();
      },
    },
    {
      name: 'migrations only touch own tables',
      run: () => {
        const prefix = modulePrefix(manifest.id);
        const offenders: string[] = [];
        for (const m of server.migrations ?? []) {
          for (const target of migrationTargets(m.up)) {
            if (!target.startsWith(prefix)) offenders.push(`migration ${m.id}: "${target}"`);
          }
        }
        if (offenders.length > 0) fail(`targets outside ${prefix}*: ${offenders.join('; ')}`);
        return Promise.resolve();
      },
    },
    {
      name: 'every route declares a level',
      run: async () => {
        const { routes } = createMockRouter(server, await freshHost(server));
        const problems: string[] = [];
        const known = new Set(routes.map(routeKey));
        for (const entry of viewWrites) {
          if (!known.has(entry)) problems.push(`viewWrites entry "${entry}" does not name a registered route`);
        }
        for (const r of routes) {
          const level: unknown = r.level;
          if (level !== 'view' && level !== 'edit') problems.push(`${routeKey(r)} has no level`);
          else if (r.method !== 'GET' && level !== 'edit' && !viewWrites.has(routeKey(r))) {
            problems.push(`${routeKey(r)} mutates but is level "view" and not listed in viewWrites`);
          }
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
    {
      name: 'view level cannot call edit routes',
      run: async () => {
        const router = createMockRouter(server, await freshHost(server));
        const problems: string[] = [];
        for (const r of router.routes) {
          const mustBeDenied = r.level === 'edit' || (r.method !== 'GET' && !viewWrites.has(routeKey(r)));
          if (!mustBeDenied) continue;
          const res = await router.call(r.method, r.path, { level: 'view' });
          if (res.status !== 403) problems.push(`${routeKey(r)} returned ${res.status} for level view, expected 403`);
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
    {
      name: 'instance-scoped routes need a visible instance',
      run: async () => {
        const host = await freshHost(server);
        host.setInstances([{ id: 'i-foreign', ownerId: 'someone-else', pageId: 'p-foreign', settings: {} }]);
        const router = createMockRouter(server, host);
        const problems: string[] = [];
        for (const r of router.routes.filter((x) => x.instance !== undefined)) {
          const path = r.path.replace(/:[A-Za-z_]\w*/g, 'x');
          const hidden = await router.call(r.method, path, { level: 'edit', instance: 'i-foreign' });
          if (hidden.status !== 404) problems.push(`${routeKey(r)} answered ${hidden.status} for an instance on a page the caller cannot see, expected 404`);
          if (r.instance === 'required') {
            const none = await router.call(r.method, path, { level: 'edit' });
            if (none.status !== 404) problems.push(`${routeKey(r)} answered ${none.status} without an instance, expected 404`);
          }
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
    {
      name: 'job survives bad upstream',
      run: async () => {
        const scenarios: Array<{ label: string; setup: (host: MockHost) => void; hang?: boolean }> = [
          { label: '(a) status 500', setup: (h) => h.respond(/.*/, { status: 500, data: { error: 'boom' } }) },
          { label: '(b) ECONNRESET', setup: (h) => h.respond(/.*/, new Error('ECONNRESET')) },
          { label: '(c) hang then abort', setup: (h) => h.respond(/.*/, 'hang'), hang: true },
          { label: '(d) html body', setup: (h) => h.respond(/.*/, { status: 200, data: '<html>not json</html>' }) },
        ];
        const problems: string[] = [];
        for (const sc of scenarios) {
          const host = await freshHost(server);
          sc.setup(host);
          for (const target of await jobTargets(server, host)) {
            const label = `job "${target.name}" ${sc.label}`;
            const controller = new AbortController();
            const timer = sc.hang
              ? setTimeout(() => {
                  controller.abort();
                  host.abortPending();
                }, 10)
              : undefined;
            const result = await settle(runJob(host, target, controller.signal), 1000);
            if (timer) clearTimeout(timer);
            if (result.kind === 'timeout') problems.push(`${label} did not settle`);
            else if (result.kind === 'err') {
              const e = result.error;
              if (!(e instanceof DashError) || e.code !== 'upstream') {
                problems.push(`${label} threw ${describeError(e)} instead of DashError('upstream')`);
              }
            }
          }
          if (host.pushed.some((p) => p.data === undefined)) problems.push(`${sc.label}: pushed undefined`);
          if (host.published.length > 0) problems.push(`${sc.label}: published an event despite upstream failure`);
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
    {
      name: 'job publishes only declared events',
      run: async () => {
        const host = await freshHost(server);
        opts.happyHttp?.(host);
        const problems: string[] = [];
        for (const target of await jobTargets(server, host)) {
          const result = await settle(runJob(host, target, new AbortController().signal), 5000);
          if (result.kind === 'timeout') problems.push(`job "${target.name}" did not settle`);
          else if (result.kind === 'err' && opts.happyHttp) {
            problems.push(`job "${target.name}" failed on happy path: ${describeError(result.error)}`);
          }
        }
        const declared: readonly string[] = manifest.publishes;
        for (const { name, payload } of host.published) {
          if (!declared.includes(name)) {
            problems.push(`published "${name}" which is not in manifest.publishes`);
            continue;
          }
          const parsed = events[name].safeParse(payload);
          if (!parsed.success) problems.push(`payload of "${name}" fails its schema: ${parsed.error.message}`);
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
    {
      name: 'snapshots contain no secrets',
      run: async () => {
        const host = await freshHost(server);
        const issued: string[] = [];
        const store = new Map<string, string>();
        // Any secret the module asks for yields a fresh sentinel.
        host.secrets.get = (name) => {
          let v = store.get(name);
          if (v === undefined) {
            v = `${SENTINEL_PREFIX}${issued.length + 1}`;
            store.set(name, v);
            issued.push(v);
          }
          return Promise.resolve(v);
        };
        opts.happyHttp?.(host);
        const problems: string[] = [];
        for (const target of await jobTargets(server, host)) {
          const result = await settle(runJob(host, target, new AbortController().signal), 5000);
          // A job that crashes before it pushes would pass this case vacuously.
          if (opts.happyHttp && result.kind !== 'ok') {
            problems.push(`job "${target.name}" did not complete on happy path (${result.kind}), the secret check would be vacuous`);
          }
        }
        if (problems.length > 0) fail(problems.join('; '));
        const leaked = JSON.stringify([host.pushed, host.published, host.notified]) ?? '';
        if (leaked.includes(SENTINEL_PREFIX)) fail('a secret value appears in pushed data, published events or notifications');
        for (const s of issued) if (leaked.includes(s)) fail(`secret ${s} leaked`);
        // Logs go to the journal: a secret there is as bad as one in a snapshot.
        const logs = JSON.stringify(host.logged) ?? '';
        if (logs.includes(SENTINEL_PREFIX)) fail('a secret value appears in host.log output');
      },
    },
    {
      name: 'job honors abort signal',
      run: async () => {
        const problems: string[] = [];
        const host = await freshHost(server);
        host.respond(/.*/, 'hang');
        for (const target of await jobTargets(server, host)) {
          const controller = new AbortController();
          // Abort the signal only: HttpOptions carries no signal, so the job itself must observe it.
          const timer = setTimeout(() => controller.abort(), 10);
          const result = await settle(runJob(host, target, controller.signal), 200);
          clearTimeout(timer);
          if (result.kind === 'timeout') problems.push(`job "${target.name}" still running 200 ms after abort`);
        }
        if (problems.length > 0) fail(problems.join('; '));
      },
    },
  ];
}

/** Registers the server contract cases with Vitest. Call from a module's server test file. */
export function runServerContractSuite(server: ModuleServer, opts: ServerSuiteOptions): void {
  for (const c of serverContractCases(server, opts)) test(c.name, c.run);
}
