import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const mounted: Array<() => void> = [];
afterEach(() => {
  for (const u of mounted.splice(0)) u();
  document.body.replaceChildren();
});

describe('detail', () => {
  it('shows the README as text only and lets editors save for later', async () => {
    const posts: string[] = [];
    const api = {
      get: (path: string) =>
        Promise.resolve(path === '/readme' ? { fullName: snapshot.fullName, text: '<img src=x onerror=1> hello' } : { items: [] }),
      post: (path: string) => {
        posts.push(path);
        return Promise.resolve({ ok: true });
      },
    } as unknown as ModuleApi;
    const target = document.createElement('div');
    document.body.append(target);
    const props = { data: snapshot, level: 'edit', isOwner: true, api, t: identityT, locale: 'en', timeZone: 'UTC', close: () => undefined };
    const inst = mount(client.Detail as unknown as Component<Record<string, unknown>>, { target, props: props });
    mounted.push(() => void unmount(inst));
    flushSync();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
    expect(target.querySelector('pre')?.textContent).toContain('hello');
    expect(target.querySelector('img')).toBeNull();
    target.querySelector<HTMLButtonElement>('button[data-edit]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(posts).toEqual(['/later']);
  });
});
