import { DashError, MeDto } from '@dash/contract';
import type { z } from 'zod';
import { api, configureApi } from './api.js';
import { stream } from './stream.svelte.js';

type Me = z.infer<typeof MeDto>;

const PUSH_WAIT_MS = 2000;

/** Removes this device's Web Push subscription while the session still works. Never throws, never waits longer than 2 s. */
async function dropPushDevice(): Promise<void> {
  try {
    if (!localStorage.getItem('dash.push.device')) return; // nothing subscribed: do not even load the push code
    const work = import('./push.js').then((m) => m.unsubscribeThisDevice());
    work.catch(() => {});
    await Promise.race([work, new Promise<void>((r) => setTimeout(r, PUSH_WAIT_MS))]);
  } catch {
    /* signing out goes on */
  }
}

class Session {
  me = $state<Me | null>(null);
  status = $state<'loading' | 'signedOut' | 'signedIn'>('loading');

  private setMe(me: Me | null): void {
    this.me = me;
    this.status = me ? 'signedIn' : 'signedOut';
    if (me) stream.connect();
    else stream.disconnect();
  }

  async refresh(): Promise<void> {
    try {
      this.setMe(await api.get('/me', MeDto));
    } catch (e) {
      if (e instanceof DashError && e.code === 'unauthenticated') this.setMe(null);
      else throw e;
    }
  }

  async login(name: string, password: string, totp?: string): Promise<void> {
    this.setMe(await api.post('/auth/login', { name, password, ...(totp ? { totp } : {}) }, MeDto));
  }

  async logout(): Promise<void> {
    await dropPushDevice();
    // On failure the server session may still be valid: stay signed in locally and let the caller report it.
    // (A 401 already clears the session through the api layer.)
    await api.post('/auth/logout');
    this.setMe(null);
  }

  /** Drop the session locally without a request (also used by the api layer on 401, and by tests). */
  clear(): void {
    this.setMe(null);
  }
}

export const session = new Session();

configureApi({ getCsrf: () => session.me?.csrf, onUnauthenticated: () => session.clear() });
