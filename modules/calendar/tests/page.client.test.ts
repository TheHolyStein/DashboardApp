import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import type { ModuleApi, PageProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { OccurrenceDto } from '../server/dto.js';

type Dated = {
  id: string; kind: string; title: string; start: string; end: string | null; allDay: boolean; icon: string | null; color: string | null;
  done: boolean | null; createdBy: string | null; creatorLabel: string | null; href: string; toggleUrl: string | null; source: string;
};

const USERS = [{ id: 'anna', name: 'Anna' }, { id: 'ben', name: 'Ben' }];
const CAL = { id: 'c1', name: 'Family', color: '#3b82f6', kind: 'local', sourceUrl: null, ownerId: 'anna', access: 'owner', shares: null };
const ICS = { id: 'c2', name: 'Holidays DE', color: '#ef4444', kind: 'subscription', sourceUrl: 'https://x.test/h.ics', ownerId: 'anna', access: 'view', shares: null };

const occ = (over: Partial<OccurrenceDto & { creatorId: string }> = {}): OccurrenceDto & { creatorId: string } => ({
  uid: 'e1@x', calendarId: 'c1', etag: '"a"', recurrenceId: null, title: 'Dentist', displayTitle: 'Dentist', description: '', location: '',
  start: '2026-12-14T10:00:00', end: '2026-12-14T11:00:00', startUtc: '2026-12-14T09:00:00.000Z', endUtc: '2026-12-14T10:00:00.000Z',
  allDay: false, timeZone: 'Europe/Berlin', rrule: null, seriesStart: '2026-12-14T10:00:00', seriesEnd: '2026-12-14T11:00:00',
  tags: [], mentions: [], color: '#3b82f6', editable: true, creatorId: 'anna', ...over,
});
const todo: Dated = {
  id: 't1', kind: 'todo', title: 'Buy flowers', start: '2026-12-14', end: null, allDay: true, icon: null, color: null, done: false,
  createdBy: 'ben', creatorLabel: null, href: '/?p=todo', toggleUrl: '/api/m/todo/items/t1/toggle', source: 'todo',
};
const meal: Dated = {
  id: 'm1', kind: 'meal', title: 'Lasagne', start: '2026-12-14', end: null, allDay: true, icon: 'utensils', color: null, done: null,
  createdBy: 'anna', creatorLabel: null, href: '/?p=recipes', toggleUrl: null, source: 'recipes',
};

interface Scenario { events?: Array<OccurrenceDto & { creatorId?: string }>; calendars?: unknown[]; dated?: () => { items: Dated[]; failed: string[] } }
function fake(sc: Scenario = {}) {
  const get = vi.fn((path: string) => {
    if (path === '/calendars') return Promise.resolve({ calendars: sc.calendars ?? [CAL] });
    if (path === '/dated') return Promise.resolve(sc.dated ? sc.dated() : { items: [todo, meal], failed: [] });
    return Promise.resolve({ events: sc.events ?? [occ()] });
  });
  const api = { get, put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi;
  return { api, get };
}

const mounted: Array<() => void> = [];
beforeEach(() => vi.setSystemTime(new Date('2026-12-14T07:00:00Z')));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  while (mounted.length > 0) mounted.pop()?.();
  document.body.innerHTML = '';
});

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await tick();
  }
  flushSync();
}

async function page(api: ModuleApi, over: Partial<PageProps> = {}): Promise<{ el: HTMLElement; call: ReturnType<typeof vi.fn<PageProps['call']>>; navigate: ReturnType<typeof vi.fn> }> {
  const call: ReturnType<typeof vi.fn<PageProps['call']>> = (over.call as ReturnType<typeof vi.fn<PageProps['call']>> | undefined) ?? vi.fn<PageProps['call']>(() => Promise.resolve(undefined));
  const navigate = vi.fn();
  const target = document.body.appendChild(document.createElement('div'));
  const props: PageProps = {
    data: null, updatedAt: null, stale: false, level: 'edit', api, t: identityT, locale: 'en-GB', timeZone: 'Europe/Berlin', now: () => Date.parse('2026-12-14T09:00:00Z'),
    params: { view: 'week', date: '2026-12-14' }, navigate, users: USERS, me: 'anna', call, ...over,
  };
  const inst = mount(client.page as unknown as Component<Record<string, unknown>>, { target, props: props as unknown as Record<string, unknown> });
  mounted.push(() => void unmount(inst));
  await settle();
  return { el: target, call, navigate };
}

const col = (el: HTMLElement): HTMLElement => el.querySelector('[data-testid="timegrid"]') as HTMLElement;
const chips = (el: HTMLElement): string[] => [...col(el).querySelectorAll('.chip[title]')].map((c) => c.getAttribute('title') ?? '');
const stubMedia = (matches: boolean): void =>
  void vi.stubGlobal('matchMedia', vi.fn(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })));

describe('calendar page', () => {
  test('is exposed by the client', () => {
    expect(client.page).toBeTypeOf('function');
  });

  test('week view shows event, todo and meal of one day with author chips', async () => {
    const { api } = fake();
    const { el } = await page(api);
    const text = col(el).textContent ?? '';
    expect(text).toContain('Dentist');
    expect(text).toContain('Buy flowers');
    expect(text).toContain('Lasagne');
    expect(chips(el).sort()).toEqual(['Anna', 'Anna', 'Ben']);
    const anna = [...col(el).querySelectorAll('.chip[title="Anna"]')][0]!;
    expect(anna.querySelector('[aria-hidden="true"]')?.textContent).toBe('A');
  });

  test('kind filter "todo" hides the event and the meal', async () => {
    const { api } = fake();
    const { el } = await page(api, { params: { view: 'week', date: '2026-12-14', kinds: 'todo' } });
    const text = col(el).textContent ?? '';
    expect(text).toContain('Buy flowers');
    expect(text).not.toContain('Dentist');
    expect(text).not.toContain('Lasagne');
  });

  test('user filter hides items of others', async () => {
    const { api } = fake();
    const { el } = await page(api, { params: { view: 'week', date: '2026-12-14', users: 'anna' } });
    const text = col(el).textContent ?? '';
    expect(text).toContain('Dentist');
    expect(text).toContain('Lasagne');
    expect(text).not.toContain('Buy flowers');
  });

  test('unticking the last person shows an empty calendar with a hint, and "Show everyone" resets', async () => {
    const { api } = fake();
    const { el, navigate } = await page(api, { params: { view: 'week', date: '2026-12-14', users: 'anna' } });
    const anna = el.querySelector<HTMLInputElement>('[data-testid="filters"] input[data-user-id="anna"]')!;
    anna.click();
    await settle();
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ users: 'none' }));
    const none = await page(api, { params: { view: 'week', date: '2026-12-14', users: 'none' } });
    const text = col(none.el).textContent ?? '';
    expect(text).not.toContain('Dentist');
    expect(text).not.toContain('Buy flowers');
    expect(none.el.querySelector('[data-testid="no-people"]')?.textContent).toContain('No people selected');
    [...none.el.querySelectorAll<HTMLButtonElement>('[data-testid="no-people"] button')][0]!.click();
    await settle();
    const arg = none.navigate.mock.calls.at(-1)?.[0] as Record<string, string>;
    expect(arg['users']).toBeUndefined();
  });

  test('toggling a kind in the filter navigates with the new params', async () => {
    const { api } = fake();
    const { el, navigate } = await page(api);
    const box = [...el.querySelectorAll<HTMLInputElement>('[data-testid="filters"] input[data-kind]')].find((b) => b.dataset['kind'] === 'meal')!;
    box.click();
    await settle();
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ kinds: 'event,todo' }));
  });

  test('an ICS event shows the subscription name instead of a person', async () => {
    const { api } = fake({ calendars: [CAL, ICS], dated: () => ({ items: [], failed: [] }), events: [occ({ calendarId: 'c2', title: 'Nikolaus', displayTitle: 'Nikolaus', creatorId: 'anna', editable: false })] });
    const { el } = await page(api, { params: { view: 'week', date: '2026-12-14' } });
    expect(chips(el)).toContain('Holidays DE');
    expect(chips(el)).not.toContain('Anna');
  });

  test('ticking a todo posts to its toggleUrl and shows it done', async () => {
    let done = false;
    const { api } = fake({ dated: () => ({ items: [{ ...todo, done }, meal], failed: [] }) });
    const tick = vi.fn((): Promise<undefined> => {
      done = true;
      return Promise.resolve(undefined);
    });
    const { el, call } = await page(api, { call: tick });
    (el.querySelector('input[type="checkbox"][aria-label="Buy flowers"]') as HTMLInputElement).click();
    await settle();
    expect(call).toHaveBeenCalledWith('POST', '/api/m/todo/items/t1/toggle');
    expect((el.querySelector('input[type="checkbox"][aria-label="Buy flowers"]') as HTMLInputElement).checked).toBe(true);
  });

  test('AddMenu: Meal links to the recipes plan for the day', async () => {
    const { api } = fake();
    const { el } = await page(api);
    (el.querySelector('[data-testid="add-menu"] button[aria-haspopup]') as HTMLButtonElement).click();
    await settle();
    const link = el.querySelector('[data-testid="add-meal"]') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('?p=recipes&pp.view=plan&pp.plan=new&pp.date=2026-12-14');
  });

  test('AddMenu: Todo posts a quick-add to the todo module', async () => {
    const { api } = fake();
    const { el, call } = await page(api);
    (el.querySelector('[data-testid="add-menu"] button[aria-haspopup]') as HTMLButtonElement).click();
    await settle();
    (el.querySelector('[data-testid="add-todo"]') as HTMLButtonElement).click();
    await settle();
    const input = el.querySelector('[data-testid="todo-title"]') as HTMLInputElement;
    input.value = 'Call mum';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    (el.querySelector('[data-testid="todo-form"]') as HTMLFormElement).requestSubmit();
    await settle();
    expect(call).toHaveBeenCalledWith('POST', '/api/m/todo/items', { list: 'day', title: 'Call mum', due: '2026-12-14' });
  });

  test('phone width defaults to the agenda, a wide screen to the week', async () => {
    stubMedia(true);
    const phone = await page(fake().api, { params: {} });
    expect(phone.el.querySelector('.agenda')).not.toBeNull();
    expect(phone.el.querySelector('[data-testid="timegrid"]')).toBeNull();
    stubMedia(false);
    const pc = await page(fake().api, { params: {} });
    expect(pc.el.querySelector('[data-testid="timegrid"]')).not.toBeNull();
  });

  test('a failed provider shows a partial notice and keeps the rest', async () => {
    const { api } = fake({ dated: () => ({ items: [todo], failed: ['recipes'] }) });
    const { el } = await page(api);
    expect(el.querySelector('[data-testid="partial"]')?.textContent).toContain('recipes');
    expect(col(el).textContent).toContain('Buy flowers');
  });

  test('a failed provider is named by its display name', async () => {
    const t: PageProps['t'] = (k, f, v) => (k === 'module.recipes.name' ? 'Recipes' : f.replace('{names}', String(v?.['names'] ?? '')));
    const { el } = await page(fake({ dated: () => ({ items: [], failed: ['recipes'] }) }).api, { t });
    expect(el.querySelector('[data-testid="partial"]')?.textContent).toContain('Recipes');
  });

  test('external items (ICS) stay visible by default and hide when External is unchecked', async () => {
    const sc = { calendars: [CAL, ICS], events: [occ({ calendarId: 'c2', title: 'Nikolaus', displayTitle: 'Nikolaus', editable: false })], dated: () => ({ items: [], failed: [] }) };
    const all = await page(fake(sc).api);
    expect(col(all.el).textContent).toContain('Nikolaus');
    const some = await page(fake(sc).api, { params: { view: 'week', date: '2026-12-14', users: 'anna,ben' } });
    expect(col(some.el).textContent).not.toContain('Nikolaus');
    const ext = await page(fake(sc).api, { params: { view: 'week', date: '2026-12-14', users: 'anna,external' } });
    expect(col(ext.el).textContent).toContain('Nikolaus');
  });

  test('month view shows author chips', async () => {
    const { el } = await page(fake().api, { params: { view: 'month', date: '2026-12-14' } });
    expect([...el.querySelectorAll('[data-testid="month"] .chip[title]')].map((c) => c.getAttribute('title')).sort()).toEqual(['Anna', 'Anna', 'Ben']);
  });
});
