/* eslint-disable @typescript-eslint/unbound-method -- asserting on vi.fn() mocks */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import { DashError, type ModuleApi } from '@dash/contract';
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
  now: () => Date.parse('2026-12-11T09:00:00Z'), params: {}, navigate: vi.fn(), users, me: 'u1', call: vi.fn(), ...over,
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
    expect(text(root.querySelector('[data-split]')!)).toBe('2 · tbsp · Olivenöl');
  });

  test('nutrition fields accept decimals (an imported 1.2 g must not block saving)', async () => {
    const root = show(client.page, pageProps(fakeApi(), { params: { view: 'edit', id: 'new' } }));
    await settle();
    const nutrition = [...root.querySelectorAll<HTMLInputElement>('input[type=number]')].slice(3);
    expect(nutrition).toHaveLength(4);
    for (const i of nutrition) expect(i.step).toBe('any');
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
    expect(text(root.querySelector('[data-split]')!)).toBe('1 · l · Water');
    expect(text(root)).toContain('Soup');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).toHaveBeenLastCalledWith('/recipes', expect.objectContaining({ title: 'Imported soup', servings: 3, ingredients: [{ raw: '1 l Water', section: null }], steps: [{ text: 'Heat.', section: null }] }));
    expect(props.navigate).toHaveBeenLastCalledWith({ view: 'recipe', id: 'new1' });
  });
});

describe('editor unsaved changes', () => {
  const edit = (root: HTMLElement): void => {
    const title = root.querySelector('input[required]') as HTMLInputElement;
    title.value = 'Changed';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  const cancelBtn = (root: HTMLElement): HTMLElement => [...root.querySelectorAll('form.editor button')].find((b) => text(b) === 'Cancel') as HTMLElement;

  test('cancel without changes leaves at once; with changes it asks "Discard changes?"', async () => {
    const props = pageProps(fakeApi(), { params: { view: 'edit', id: 'r1' } });
    const root = show(client.page, props);
    await settle();
    cancelBtn(root).click();
    expect(props.navigate).toHaveBeenCalledTimes(1);
    vi.mocked(props.navigate).mockClear();
    edit(root);
    cancelBtn(root).click();
    await settle();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(text(root)).toContain('Discard changes?');
    [...root.querySelectorAll('form.editor button')].find((b) => text(b) === 'Discard changes?')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(props.navigate).toHaveBeenCalledWith({ view: 'recipe', id: 'r1' });
  });
});

describe('fixes', () => {
  const getWith = (r: object) => (p: string) => (p === '/tags' ? tags : p === '/recipes' ? [card] : p === '/plan' ? [] : r);
  const submit = (root: HTMLElement): void => void root.querySelector('form.editor')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

  test('editing a recipe with an image keeps its imageBlob', async () => {
    const api = fakeApi({ get: getWith({ ...recipe, imageUrl: '/api/m/recipes/image/abc123' }), put: () => recipe });
    const root = show(client.page, pageProps(api, { params: { view: 'edit', id: 'r1' } }));
    await settle();
    submit(root);
    await settle();
    expect(api.put).toHaveBeenCalledWith('/recipes/r1', expect.objectContaining({ imageBlob: 'abc123', version: 3 }));
  });

  test('saving a saved recipe keeps its parsed fields and category', async () => {
    const api = fakeApi({ put: () => recipe });
    const root = show(client.page, pageProps(api, { params: { view: 'edit', id: 'r1' } }));
    await settle();
    submit(root);
    await settle();
    const sent = api.put.mock.calls[0]?.[1] as { ingredients: Array<Record<string, unknown>> };
    expect(sent.ingredients[0]).toMatchObject({ raw: '200 g Flour', qty: 200, unit: 'g', name: 'Flour', category: 'pantry' });
  });

  test('correcting the unit tbsp to tsp is sent as structured fields', async () => {
    const api = fakeApi({ post: () => ({ ...recipe, id: 'n1' }) });
    const root = show(client.page, pageProps(api, { params: { view: 'edit', id: 'new' } }));
    await settle();
    const area = root.querySelector('textarea[aria-describedby]') as HTMLTextAreaElement;
    area.value = '2 EL Olivenöl';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const unit = root.querySelector('.parsed select') as HTMLSelectElement;
    unit.value = 'tsp';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(text(root.querySelector('[data-split]')!)).toBe('2 · tsp · Olivenöl');
    (root.querySelector('input[required]') as HTMLInputElement).value = 'Dressing';
    (root.querySelector('input[required]') as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
    submit(root);
    await settle();
    expect(api.post).toHaveBeenCalledWith('/recipes', expect.objectContaining({ ingredients: [expect.objectContaining({ raw: '2 EL Olivenöl', qty: 2, unit: 'tsp', name: 'Olivenöl' })] }));
  });

  test('a 409 on save shows the conflict message', async () => {
    const api = fakeApi({ put: () => Promise.reject(new DashError('conflict', 'changed')) });
    const root = show(client.page, pageProps(api, { params: { view: 'edit', id: 'r1' } }));
    await settle();
    submit(root);
    await settle();
    expect(text(root.querySelector('[role=alert]')!)).toContain('Someone else changed');
  });

  test('a range scales both ends', async () => {
    const r = { ...recipe, ingredients: [{ id: 'i', section: null, raw: '2-3 cloves Garlic', qty: 2, qtyMax: 3, unit: 'clove', name: 'Garlic', note: null, category: 'produce' }] };
    const root = show(client.page, pageProps(fakeApi({ get: getWith(r) }), { params: { view: 'recipe', id: 'r1' } }));
    await settle();
    (root.querySelector('button[aria-label="More servings"]') as HTMLElement).click();
    (root.querySelector('button[aria-label="More servings"]') as HTMLElement).click();
    flushSync();
    expect(text(root)).toContain('4–6 clove Garlic');
  });

  test('search waits for a pause before asking the server', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const api = fakeApi();
      const root = show(client.page, pageProps(api));
      await vi.advanceTimersByTimeAsync(0);
      const input = root.querySelector('input[type=search]') as HTMLInputElement;
      for (const v of ['p', 'pa', 'pas']) {
        input.value = v;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await vi.advanceTimersByTimeAsync(100);
      expect(api.get.mock.calls.filter((c) => c[0] === '/recipes').length).toBe(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(api.get).toHaveBeenLastCalledWith('/recipes', { q: 'pas' });
      expect(api.get.mock.calls.filter((c) => c[0] === '/recipes').length).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a failed delete says so', async () => {
    const api = fakeApi({ delete: () => Promise.reject(new Error('x')) });
    const root = show(client.page, pageProps(api, { params: { view: 'recipe', id: 'r1' } }));
    await settle();
    for (const label of ['Delete', 'Yes, delete']) {
      [...root.querySelectorAll('button')].find((b) => text(b) === label)!.click();
      flushSync();
    }
    await settle();
    expect(text(root)).toContain('Could not delete');
  });

  test('dropping a recipe card on a day opens the plan form with recipe and date', async () => {
    viewport(1200);
    const root = show(client.page, pageProps(fakeApi(), { params: { view: 'plan', date: '2026-12-14' } }));
    await settle();
    const tray = root.querySelector('[data-recipe-card="r1"]') as HTMLElement;
    tray.dispatchEvent(new Event('dragstart', { bubbles: true }));
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    root.querySelector('[data-day="2026-12-16"]')!.dispatchEvent(drop);
    flushSync();
    expect((root.querySelector('input[type=date]') as HTMLInputElement).value).toBe('2026-12-16');
    expect((root.querySelector('.plan-form select') as HTMLSelectElement).value).toBe('r1');
  });
});

describe('planner', () => {
  const plan = [{ id: 'p1', recipeId: 'r1', recipeTitle: 'Pasta', date: '2026-12-14', slot: 'dinner', servings: 3, note: null, createdBy: 'u2' }];
  const planApi = (post?: (p: string, b?: unknown) => unknown) => fakeApi({ get: (p) => (p === '/plan' ? plan : p === '/tags' ? tags : p === '/recipes' ? [card] : recipe), ...(post ? { post } : {}) });
  const planProps = (api: ModuleApi, params: Record<string, string>) => pageProps(api, { params: { view: 'plan', date: '2026-12-14', ...params } });

  test('the planner takes today from the page clock', async () => {
    const root = show(client.page, pageProps(planApi(), { params: { view: 'plan' }, now: () => Date.parse('2026-03-04T10:00:00Z') }));
    await settle();
    expect(root.querySelector('.day.today')?.getAttribute('data-day')).toBe('2026-03-04');
  });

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

describe('planner leftovers and nutrition', () => {
  const nut = { kcal: 500, proteinG: 20, carbsG: 60, fatG: 10 };
  const base = { recipeId: 'r1', recipeTitle: 'Pasta', slot: 'dinner', note: null, createdBy: 'u2', leftovers: [] as unknown[], leftoverOf: null as string | null };
  const plan = [
    { ...base, id: 'p1', date: '2026-12-14', servings: 2, nutrition: nut, leftovers: [{ id: 'p2', day: '2026-12-15', slot: 'dinner', servings: 2 }] },
    { ...base, id: 'p2', date: '2026-12-15', servings: 2, nutrition: nut, leftoverOf: 'p1' },
    { ...base, id: 'p3', date: '2026-12-16', servings: 1, nutrition: null },
  ];
  const mk = (extra: Parameters<typeof fakeApi>[0] = {}) =>
    fakeApi({ get: (p) => (p === '/plan' ? plan : p === '/tags' ? tags : p === '/recipes' ? [card] : recipe), ...extra });
  const props = (api: ModuleApi, params: Record<string, string> = {}) => pageProps(api, { params: { view: 'plan', date: '2026-12-14', ...params } });
  const submit = (root: HTMLElement) => root.querySelector('.plan-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

  test('leftover entries carry the mark and the group of their meal', async () => {
    const root = show(client.page, props(mk()));
    await settle();
    const left = root.querySelector('[data-entry="p2"]')!;
    expect(left.hasAttribute('data-leftover')).toBe(true);
    expect(text(left)).toContain('↺');
    expect(left.getAttribute('data-hue')).toBe(root.querySelector('[data-entry="p1"]')!.getAttribute('data-hue'));
    expect(root.querySelector('[data-entry="p1"]')!.hasAttribute('data-leftover')).toBe(false);
  });

  test('day and week totals, partial badge only where a meal lacks nutrition', async () => {
    const root = show(client.page, props(mk()));
    await settle();
    expect(text(root.querySelector('[data-day="2026-12-14"] [data-totals]')!)).toContain('1,000 kcal');
    expect(root.querySelector('[data-day="2026-12-14"] [data-partial]')).toBeNull();
    expect(root.querySelector('[data-day="2026-12-16"] [data-partial]')).not.toBeNull();
    expect(text(root.querySelector('[data-week-total]')!)).toContain('2,000 kcal');
    expect(root.querySelector('[data-week-total] [data-partial]')).not.toBeNull();
  });

  test('"Also eat on…" posts the leftover days with the new entry', async () => {
    const api = mk({ post: () => ({ ...plan[0] }) });
    const root = show(client.page, props(api, { plan: 'new', date: '2026-12-16', recipe: 'r1' }));
    await settle();
    (root.querySelector('[data-add-leftover]') as HTMLElement).click();
    flushSync();
    const day = root.querySelector('[data-leftover-row] input[type=date]') as HTMLInputElement;
    expect(day.value).toBe('2026-12-17');
    submit(root);
    await settle();
    expect(api.post).toHaveBeenCalledWith('/plan', { recipeId: 'r1', date: '2026-12-16', slot: 'dinner', servings: 2, leftovers: [{ day: '2026-12-17', servings: 2 }] });
  });

  test('editing a meal sends its leftover set; editing a leftover offers none', async () => {
    const api = mk({ patch: () => ({ ...plan[0] }) });
    const root = show(client.page, props(api));
    await settle();
    (root.querySelector('[data-entry="p1"] button[aria-label="Edit meal"]') as HTMLElement).click();
    flushSync();
    expect(root.querySelectorAll('[data-leftover-row]').length).toBe(1);
    submit(root);
    await settle();
    expect(api.patch).toHaveBeenCalledWith('/plan/p1', { date: '2026-12-14', slot: 'dinner', servings: 2, note: null, leftovers: [{ day: '2026-12-15', servings: 2 }] });
    (root.querySelector('[data-entry="p2"] button[aria-label="Edit meal"]') as HTMLElement).click();
    flushSync();
    expect(root.querySelector('.leftovers')).toBeNull();
  });

  test('removing a meal with leftovers asks first', async () => {
    const api = mk({ delete: () => undefined });
    const root = show(client.page, props(api));
    await settle();
    (root.querySelector('[data-entry="p1"] button[aria-label="Remove meal"]') as HTMLElement).click();
    flushSync();
    expect(api.delete).not.toHaveBeenCalled();
    (root.querySelector('[data-confirm-remove]') as HTMLElement).click();
    await settle();
    expect(api.delete).toHaveBeenCalledWith('/plan/p1');
  });

  test('removing a meal without leftovers needs a second tap', async () => {
    const api = mk({ delete: () => undefined });
    const root = show(client.page, props(api));
    await settle();
    (root.querySelector('[data-entry="p3"] button[aria-label="Remove meal"]') as HTMLElement).click();
    await settle();
    expect(api.delete).not.toHaveBeenCalled();
    [...root.querySelectorAll('[data-entry="p3"] button')].find((b) => text(b) === 'Sure?')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(api.delete).toHaveBeenCalledWith('/plan/p3');
  });

  test('a tray card is a button that opens the form with its recipe, today or Monday', async () => {
    viewport(1200);
    const root = show(client.page, props(mk()));
    await settle();
    (root.querySelector('[data-recipe-card="r1"] button') as HTMLElement).click();
    flushSync();
    expect((root.querySelector('.plan-form select') as HTMLSelectElement).value).toBe('r1');
    expect((root.querySelector('input[type=date]') as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('identical ingredient lines', () => {
  test('two "salt" lines render; a correction on the second affects only it and survives editing its text', async () => {
    const api = fakeApi({ post: () => ({ ...recipe, id: 'n1' }) });
    const root = show(client.page, pageProps(api, { params: { view: 'edit', id: 'new' } }));
    await settle();
    const area = root.querySelector('textarea[aria-describedby]') as HTMLTextAreaElement;
    const type = (v: string): void => {
      area.value = v;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    };
    type('1 pinch salt\n1 pinch salt');
    expect(root.querySelectorAll('[data-split]').length).toBe(2);
    const second = root.querySelectorAll('.parsed li')[1] as HTMLElement;
    const unit = second.querySelector('select') as HTMLSelectElement;
    unit.value = 'tsp';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    const split = () => [...root.querySelectorAll('[data-split]')].map(text);
    expect(split()).toEqual(['1 · pinch · salt', '1 · tsp · salt']);
    type('1 pinch salt\n1 pinch fine salt');
    expect(split()).toEqual(['1 · pinch · salt', '1 · pinch · fine salt']); // the text changed: the correction no longer applies
  });

  test('inserting a line above parsed lines leaves sections and corrections on their own ingredients', async () => {
    const three = {
      ...recipe,
      ingredients: [
        { id: 'a', section: null, raw: '200 g Flour', qty: 200, qtyMax: null, unit: 'g', name: 'Flour', note: null, category: 'pantry' },
        { id: 'b', section: 'For the sauce', raw: '2 tbsp Oil', qty: 2, qtyMax: null, unit: 'tbsp', name: 'Oil', note: null, category: 'pantry' },
        { id: 'c', section: 'For the sauce', raw: '1 tsp Salt', qty: 1, qtyMax: null, unit: 'tsp', name: 'Salt', note: null, category: 'spices' },
      ],
    };
    const api = fakeApi({ get: (p) => (p === '/tags' ? tags : p === '/recipes' ? [card] : p === '/plan' ? [] : three), put: () => recipe });
    const root = show(client.page, pageProps(api, { params: { view: 'edit', id: 'r1' } }));
    await settle();
    const area = root.querySelector('textarea[aria-describedby]') as HTMLTextAreaElement;
    const type = (v: string): void => {
      area.value = v;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    };
    const oil = root.querySelectorAll('.parsed li')[1] as HTMLElement;
    const unit = oil.querySelector('select') as HTMLSelectElement;
    unit.value = 'tsp';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    type('1 egg\n200 g Flour\n2 tbsp Oil\n1 tsp Salt');
    expect([...root.querySelectorAll('[data-split]')].map(text)).toEqual(['1 · egg', '200 · g · Flour', '2 · tsp · Oil', '1 · tsp · Salt']);
    root.querySelector('form.editor')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    const sent = api.put.mock.calls[0]?.[1] as { ingredients: Array<Record<string, unknown>> };
    expect(sent.ingredients.map((i) => [i['raw'], i['section'] ?? null])).toEqual([
      ['1 egg', null],
      ['200 g Flour', null],
      ['2 tbsp Oil', 'For the sauce'],
      ['1 tsp Salt', 'For the sauce'],
    ]);
  });
});
