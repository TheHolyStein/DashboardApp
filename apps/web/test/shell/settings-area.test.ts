import { expect, it } from 'vitest';
import { createSettingsArea } from '../../src/lib/ui-state.svelte.js';

/** A browser history that works: entries, back, popstate. */
function browser(start: string) {
  const entries = [start];
  const location = { pathname: '', search: '', hash: '' };
  let pop = (): void => undefined;
  const sync = (): void => {
    const u = new URL(entries.at(-1)!, 'http://localhost');
    Object.assign(location, { pathname: u.pathname, search: u.search, hash: u.hash });
  };
  sync();
  const history = {
    pushState: (_s: unknown, _t: string, url?: string | URL | null) => (entries.push(String(url)), sync()),
    replaceState: (_s: unknown, _t: string, url?: string | URL | null) => (entries.splice(-1, 1, String(url)), sync()),
    back: () => (entries.pop(), sync(), pop()),
  };
  return { entries, history, area: createSettingsArea({ history, location, window: { addEventListener: (_t, fn) => void (pop = fn) } }) };
}

it('closing goes back to where settings were opened', () => {
  const b = browser('/p/a');
  b.area.show('account');
  b.area.show('pages');
  b.area.close();
  expect([b.area.open, b.entries]).toEqual([false, ['/p/a']]);
});

it('closing stays on a page that was added while settings were open', () => {
  const b = browser('/p/a');
  b.area.show('pages');
  b.history.replaceState(null, '', '/p/new?s=pages'); // what the page store does after adding
  b.area.close();
  expect([b.area.open, b.entries]).toEqual([false, ['/p/a', '/p/new']]);
  b.area.show('account');
  b.area.close();
  expect([b.area.open, b.entries]).toEqual([false, ['/p/a', '/p/new']]);
});
