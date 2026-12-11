/* eslint-disable @typescript-eslint/unbound-method -- asserting on vi.fn() mocks */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import { reactiveProps } from './client-props.svelte.js';
import client from '../client/index.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'detail' });

const mounted: Array<() => void> = [];
afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function show(component: unknown, props: object): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'));
  const instance = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(instance));
  flushSync();
  return target;
}
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
}
const text = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
function viewport(width: number): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: width <= 640 && q.includes('max-width: 640px'), addEventListener: () => undefined, removeEventListener: () => undefined }));
}

const recipe = {
  id: 'r1', title: 'Pasta', description: null, servings: 2, prepMin: 10, cookMin: 20, sourceUrl: null, imageUrl: null,
  nutrition: { kcal: 320 }, tagIds: ['t1'], version: 3,
  ingredients: [
    { id: 'i1', section: null, raw: '200 g Flour', qty: 200, qtyMax: null, unit: 'g', name: 'Flour', note: null, category: 'pantry' },
    { id: 'i2', section: null, raw: 'Salt to taste', qty: null, qtyMax: null, unit: null, name: 'Salt to taste', note: null, category: 'spices' },
  ],
  steps: [{ section: null, text: 'Boil.' }],
};
const card = { id: 'r1', title: 'Pasta', imageUrl: null, prepMin: 10, cookMin: 20, tagIds: ['t1'], servings: 2 };
const tags = [{ id: 't1', name: 'Quick', colour: '#3366cc' }, { id: 't2', name: 'Vegan', colour: '#228844' }];

type Calls = { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
function fakeApi(over: Partial<Record<keyof Calls, (path: string, arg?: unknown) => unknown>> = {}): Calls & ModuleApi {
  const route = (path: string): unknown => {
    if (path === '/tags') return tags;
    if (path === '/recipes') return [card];
    if (path.startsWith('/recipes/')) return recipe;
    if (path === '/plan') return [];
    return undefined;
  };
  const api = {
    get: vi.fn((path: string, q?: unknown) => Promise.resolve((over.get ?? route)(path, q))),
    post: vi.fn((path: string, b?: unknown) => Promise.resolve(over.post?.(path, b))),
    put: vi.fn((path: string, b?: unknown) => Promise.resolve(over.put?.(path, b))),
    patch: vi.fn((path: string, b?: unknown) => Promise.resolve(over.patch?.(path, b))),
    delete: vi.fn((path: string) => Promise.resolve(over.delete?.(path))),
  };
  return api as unknown as Calls & ModuleApi;
}

const users = [{ id: 'u1', name: 'Dana' }, { id: 'u2', name: 'Eli' }];
const pageProps = (api: ModuleApi, over: Record<string, unknown> = {}) => ({
  data: null, updatedAt: null, stale: false, level: 'edit', api, t: identityT, locale: 'en', timeZone: 'UTC',
  params: {}, navigate: vi.fn(), users, me: 'u1', call: vi.fn(), ...over,
});

beforeEach(() => viewport(1200));

describe('tile', () => {
  test('lists planned meals and links to the page', () => {
    const root = show(client.Tile, { t: identityT, data: loadFixture(moduleDir, 'tile'), stale: false });
    expect([...root.querySelectorAll('li')].map(text)).toEqual(['Lunch Lentil soup', 'Dinner Lasagne']);
    expect(root.querySelector('a')?.getAttribute('href')).toContain('?p=recipes');
  });
});

describe('list', () => {
  test('filters by the selected tag through GET /recipes?tags=', async () => {
    const api = fakeApi();
    const root = show(client.page, pageProps(api));
    await settle();
    expect(api.get).toHaveBeenCalledWith('/recipes', {});
    const chip = [...root.querySelectorAll('button[aria-pressed]')].find((b) => text(b) === 'Vegan') as HTMLElement;
    chip.click();
    await settle();
    expect(api.get).toHaveBeenLastCalledWith('/recipes', { tags: 't2' });
  });

  test('a viewer sees no edit buttons', async () => {
    const root = show(client.page, pageProps(fakeApi(), { level: 'view' }));
    await settle();
    expect(root.querySelector('[data-edit]')).toBeNull();
    expect(text(root)).toContain('Pasta');
  });

  test('opening a card navigates to the recipe view', async () => {
    const props = pageProps(fakeApi());
    const root = show(client.page, props);
    await settle();
    (root.querySelector('.open') as HTMLElement).click();
    expect(props.navigate).toHaveBeenCalledWith({ view: 'recipe', id: 'r1' });
  });
});

describe('recipe view', () => {
  test('servings 2 to 4 doubles 200 g and leaves "Salt to taste" alone', async () => {
    const root = show(client.page, pageProps(fakeApi(), { params: { view: 'recipe', id: 'r1' } }));
    await settle();
    expect(text(root)).toContain('200 g Flour');
    (root.querySelector('button[aria-label="More servings"]') as HTMLElement).click();
    (root.querySelector('button[aria-label="More servings"]') as HTMLElement).click();
    flushSync();
    expect(text(root.querySelector('[data-servings]')!)).toBe('4');
    expect(text(root)).toContain('400 g Flour');
    expect(text(root)).toContain('Salt to taste');
  });

  test('shows nutrition per serving and hides absent fields', async () => {
    const root = show(client.page, pageProps(fakeApi(), { params: { view: 'recipe', id: 'r1' } }));
    await settle();
    expect(text(root)).toContain('kcal 320');
    expect(text(root)).not.toContain('Protein');
  });

  test('Plan… opens the planner with the recipe preselected', async () => {
    const props = pageProps(fakeApi(), { params: { view: 'recipe', id: 'r1' } });
    const root = show(client.page, props);
    await settle();
    [...root.querySelectorAll('button')].find((b) => text(b) === 'Plan…')!.click();
    expect(props.navigate).toHaveBeenCalledWith({ view: 'plan', plan: 'new', recipe: 'r1' });
  });
});

describe('editor and import', () => {
  test('shows the live parse of an ingredient line', async () => {
    const root = show(client.page, pageProps(fakeApi(), { params: { view: 'edit', id: 'new' } }));
    await settle();
    const area = root.querySelector('textarea[aria-describedby]') as HTMLTextAreaElement;
    area.value = '2 EL Olivenöl';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(text(root.querySelector('.parsed')!)).toBe('2 · tbsp · Olivenöl');
  });

  test('import posts the URL, opens the editor prefilled, and saving calls POST /recipes', async () => {
    const draft = { title: 'Imported soup', servings: 3, ingredients: [{ raw: '1 l Water' }], steps: [{ text: 'Heat.' }], tagIds: [] };
    const api = fakeApi({ post: (path) => (path === '/import' ? { draft, suggestedTags: ['Soup'], warnings: [] } : { ...recipe, id: 'new1' }) });
    const props = reactiveProps(pageProps(api));
    props.navigate = vi.fn((p: Record<string, string>) => void (props.params = p));
    const root = show(client.page, props);
    await settle();
    [...root.querySelectorAll('button')].find((b) => text(b) === 'Import from URL')!.click();
    flushSync();
    const url = root.querySelector('input[type=url]') as HTMLInputElement;
    url.value = 'https://example.org/soup';
    url.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).toHaveBeenCalledWith('/import', { url: 'https://example.org/soup' });
    expect((root.querySelector('input[required]') as HTMLInputElement).value).toBe('Imported soup');
    expect(text(root.querySelector('.parsed')!)).toBe('1 · l · Water');
    expect(text(root)).toContain('Soup');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).toHaveBeenLastCalledWith('/recipes', expect.objectContaining({ title: 'Imported soup', servings: 3, ingredients: [{ raw: '1 l Water', section: null }], steps: [{ text: 'Heat.', section: null }] }));
    expect(props.navigate).toHaveBeenLastCalledWith({ view: 'recipe', id: 'new1' });
  });
});

describe('planner', () => {
  const plan = [{ id: 'p1', recipeId: 'r1', recipeTitle: 'Pasta', date: '2026-12-14', slot: 'dinner', servings: 3, note: null, createdBy: 'u2' }];
  const planApi = (post?: (p: string, b?: unknown) => unknown) => fakeApi({ get: (p) => (p === '/plan' ? plan : p === '/tags' ? tags : p === '/recipes' ? [card] : recipe), ...(post ? { post } : {}) });
  const planProps = (api: ModuleApi, params: Record<string, string>) => pageProps(api, { params: { view: 'plan', date: '2026-12-14', ...params } });

  test('width 1200 renders a 7-column grid with a "+" per day', async () => {
    viewport(1200);
    const root = show(client.page, planProps(planApi(), {}));
    await settle();
    expect(root.querySelector('.week')?.getAttribute('data-layout')).toBe('grid');
    expect(root.querySelectorAll('[data-day]').length).toBe(7);
    expect(root.querySelectorAll('button[data-add]').length).toBe(7);
  });

  test('width 400 renders a day list with a "+" per day', async () => {
    viewport(400);
    const root = show(client.page, planProps(planApi(), {}));
    await settle();
    expect(root.querySelector('.week')?.getAttribute('data-layout')).toBe('list');
    expect(root.querySelectorAll('button[data-add]').length).toBe(7);
  });

  test('each entry shows its creator as a UserChip', async () => {
    const root = show(client.page, planProps(planApi(), {}));
    await settle();
    const entry = root.querySelector('[data-entry="p1"]')!;
    expect(text(entry)).toContain('Pasta');
    expect(text(entry.querySelector('.chip')!)).toContain('Eli');
  });

  test('params plan=new&date opens the plan form with the date set, and saving posts the entry', async () => {
    const api = planApi(() => ({ ...plan[0] }));
    const props = planProps(api, { plan: 'new', date: '2026-12-16' });
    const root = show(client.page, props);
    await settle();
    const date = root.querySelector('input[type=date]') as HTMLInputElement;
    expect(date.value).toBe('2026-12-16');
    const select = root.querySelector('.plan-form select') as HTMLSelectElement;
    select.value = 'r1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    root.querySelector('.plan-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).toHaveBeenCalledWith('/plan', { recipeId: 'r1', date: '2026-12-16', slot: 'dinner', servings: 2 });
  });
});
