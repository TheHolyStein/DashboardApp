import { z } from 'zod';
import { api } from './api.js';
import { session } from './session.svelte.js';

const UsersDto = z.array(z.object({ id: z.string(), name: z.string() }));
export type UserRef = z.infer<typeof UsersDto>[number];

export interface UsersDeps {
  get: (path: string) => Promise<unknown>;
  getUserId: () => string | null;
}

/** Household members (`GET /api/users`), loaded once per signed-in user. */
export function createUsers(deps: UsersDeps) {
  let list = $state<UserRef[]>([]);
  let loadedFor: string | null = null;
  let inflight: Promise<void> | null = null;

  async function load(): Promise<void> {
    const me = deps.getUserId();
    if (!me) return;
    if (loadedFor === me) return;
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        list = UsersDto.parse(await deps.get('/users'));
        loadedFor = me;
      } catch {
        /* pages still work without names; the next page open retries */
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  return {
    get list(): UserRef[] {
      return list;
    },
    load,
    clear(): void {
      list = [];
      loadedFor = null;
    },
  };
}

export const users = createUsers({ get: (p) => api.get(p), getUserId: () => session.me?.id ?? null });

// Sign-out drops the list so the next user never sees it.
$effect.root(() => {
  $effect(() => {
    if (!session.me) users.clear();
  });
});
