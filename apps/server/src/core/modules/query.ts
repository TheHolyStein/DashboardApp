import {
  DashError,
  queries,
  type HostServices,
  type ModuleId,
  type ModuleServer,
  type PermissionLevel,
  type QueryAnswer,
  type QueryArgs,
  type QueryName,
} from '@dash/contract';
import type { LoggerLike } from './deps.js';

export const QUERY_TIMEOUT_MS = 2_000;

export interface QueryBrokerDeps {
  grants: { levelFor(userId: string, moduleId: ModuleId): PermissionLevel };
  now(): Date;
  /** Per-provider limit; default 2000 ms. */
  timeoutMs?: number;
  log: Pick<LoggerLike, 'warn'>;
}

export interface QueryBroker {
  /** Makes the module known: as a caller (manifest.queries) and as a provider (manifest.provides + answer). */
  register(mod: ModuleServer, host: HostServices): void;
  /**
   * Asks every provider the user may use. A provider that throws, times out or returns an invalid item is
   * listed in `failed` and contributes nothing; the others still answer. Rejects `forbidden` when `caller`
   * did not declare the query and `invalid` for bad args.
   */
  ask<Q extends QueryName>(caller: ModuleId, name: Q, args: QueryArgs<Q>, as: string): Promise<QueryAnswer<Q>>;
}

class TimedOut extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimedOut(`no answer within ${ms} ms`)), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

export function createQueryBroker(deps: QueryBrokerDeps): QueryBroker {
  const mods = new Map<ModuleId, { server: ModuleServer; host: HostServices }>();
  const timeoutMs = deps.timeoutMs ?? QUERY_TIMEOUT_MS;

  return {
    register(server, host) {
      mods.set(server.manifest.id, { server, host });
    },
    async ask(caller, name, args, as) {
      const def = Object.hasOwn(queries, name) ? queries[name] : undefined;
      if (!def) throw new DashError('invalid', `Unknown query ${String(name)}`);
      const declared = mods.get(caller)?.server.manifest.queries;
      if (!declared?.includes(name)) throw new DashError('forbidden', `Module ${caller} did not declare query ${name}`);
      const parsedArgs = def.args.safeParse(args);
      if (!parsedArgs.success) throw new DashError('invalid', `Invalid arguments for ${name}`, parsedArgs.error.issues);

      const providers = [...mods.values()].filter(
        (m) => m.server.manifest.provides?.includes(name) && typeof m.server.answer?.[name] === 'function',
      );
      const ctx = { userId: as, now: deps.now() };
      const failed: string[] = [];
      const parts = await Promise.all(
        providers.map(async ({ server, host }): Promise<unknown[]> => {
          const id = server.manifest.id;
          if (deps.grants.levelFor(as, id) === 'none') return [];
          try {
            const answer = server.answer?.[name] as (c: typeof ctx, a: unknown, h: HostServices) => Promise<unknown[]>;
            const raw = await withTimeout(Promise.resolve().then(() => answer(ctx, parsedArgs.data, host)), timeoutMs);
            if (!Array.isArray(raw)) throw new Error('answer is not a list');
            return raw.map((r) => ({ ...def.result.parse(r), source: id }));
          } catch (err) {
            failed.push(id);
            deps.log.warn({ module: id, query: name, err: err instanceof Error ? err.message : String(err) }, 'query provider failed');
            return [];
          }
        }),
      );
      const items = parts.flat();
      failed.sort();
      return { items, failed } as never;
    },
  };
}
