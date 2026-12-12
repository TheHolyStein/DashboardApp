<script lang="ts">
  // Meal plan: Monday to Sunday. A 7-column grid on wide screens, a day list with "+" per day on narrow ones.
  import { onMount, untrack } from 'svelte';
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, UserChip } from '@dash/ui';
  import { addDays, dayLabel, isDate, localToday, mondayOf, SLOTS, type PlanEntry, type RecipeCard, type Slot } from './store.svelte.js';

  type Props = {
    api: ModuleApi;
    t: Translate;
    locale: string;
    timeZone: string;
    /** The current time in epoch ms, from the page's single clock. */
    now: () => number;
    users: ReadonlyArray<{ id: string; name: string }>;
    canEdit: boolean;
    params: Record<string, string>;
    navigate: (params: Record<string, string>) => void;
  };
  let { api, t, locale, timeZone, now, users, canEdit, params, navigate }: Props = $props();

  type Form = { id: string | null; recipeId: string; date: string; slot: Slot; servings: number; note: string };

  const today = untrack(() => localToday(timeZone, now()));
  let monday = $state(mondayOf(untrack(() => (isDate(params['date']) ? (params['date'] as string) : today))));
  let entries = $state<PlanEntry[]>([]);
  let recipes = $state<RecipeCard[]>([]);
  let narrow = $state(false);
  let form = $state<Form | null>(null);
  let error = $state('');
  let busy = $state(false);
  let seq = 0;

  const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  const nameOf = (id: string): string => users.find((u) => u.id === id)?.name ?? '?';
  const SLOT_LABEL: Record<Slot, [string, string]> = {
    breakfast: ['module.recipes.slot.breakfast', 'Breakfast'],
    lunch: ['module.recipes.slot.lunch', 'Lunch'],
    snack: ['module.recipes.slot.snack', 'Snack'],
    dinner: ['module.recipes.slot.dinner', 'Dinner'],
  };

  async function load(): Promise<void> {
    const mine = ++seq;
    try {
      const rows = await api.get<PlanEntry[]>('/plan', { from: monday, to: addDays(monday, 6) });
      if (mine === seq) entries = rows;
    } catch {
      if (mine === seq) error = t('module.recipes.planFailed', 'Could not load the plan.');
    }
  }

  $effect(() => {
    void monday;
    void load();
  });

  onMount(() => {
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 640px)') : null;
    narrow = mq?.matches ?? false;
    const onChange = (e: MediaQueryListEvent): void => void (narrow = e.matches);
    mq?.addEventListener('change', onChange);
    if (canEdit) {
      api.get<RecipeCard[]>('/recipes').then((r) => (recipes = r)).catch(() => undefined);
    }
    return () => mq?.removeEventListener('change', onChange);
  });

  function openNew(date: string, recipeId = ''): void {
    const recipe = recipes.find((r) => r.id === recipeId);
    form = { id: null, recipeId, date, slot: 'dinner', servings: recipe?.servings ?? 2, note: '' };
  }
  // A deep link (`plan=new&date=…&recipe=…`) opens the form once.
  $effect(() => {
    if (params['plan'] !== 'new') return;
    const date = isDate(params['date']) ? (params['date'] as string) : today;
    const recipeId = params['recipe'] ?? '';
    untrack(() => {
      if (!form) openNew(date, recipeId);
    });
  });
  // The deep link may name a recipe before the recipe list has arrived.
  $effect(() => {
    const first = recipes[0];
    if (form && form.id === null && form.recipeId === '' && first) {
      const wanted = recipes.find((r) => r.id === untrack(() => params['recipe']));
      if (wanted) untrack(() => form && ((form.recipeId = wanted.id), (form.servings = wanted.servings)));
    }
  });

  // Wide screens: recipe cards from the tray can be dropped on a day, which opens the plan form for it.
  let dragging: string | null = null;
  const dragStart = (e: DragEvent, id: string): void => {
    dragging = id;
    e.dataTransfer?.setData('text/plain', id);
  };
  function dropOn(e: DragEvent, day: string): void {
    e.preventDefault();
    const id = e.dataTransfer?.getData('text/plain') || dragging;
    dragging = null;
    if (id && recipes.some((r) => r.id === id)) openNew(day, id);
  }

  function closeForm(): void {
    form = null;
    error = '';
    if (params['plan']) navigate({ view: 'plan', date: monday });
  }

  function pickRecipe(id: string): void {
    if (!form) return;
    form.recipeId = id;
    const r = recipes.find((x) => x.id === id);
    if (r) form.servings = r.servings;
  }

  async function submit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!form || form.recipeId === '' || busy) return;
    busy = true;
    error = '';
    const f = form;
    const servings = Math.min(50, Math.max(1, Math.round(f.servings) || 1));
    try {
      if (f.id === null) {
        const body: Record<string, unknown> = { recipeId: f.recipeId, date: f.date, slot: f.slot, servings };
        if (f.note.trim() !== '') body['note'] = f.note.trim();
        await api.post('/plan', body);
      } else {
        await api.patch(`/plan/${encodeURIComponent(f.id)}`, { date: f.date, slot: f.slot, servings, note: f.note.trim() === '' ? null : f.note.trim() });
      }
      const when = f.date;
      form = null;
      if (params['plan']) navigate({ view: 'plan', date: when });
      if (when < monday || when > addDays(monday, 6)) monday = mondayOf(when);
      else await load();
    } catch {
      error = t('module.recipes.planSaveFailed', 'Could not save the meal.');
    } finally {
      busy = false;
    }
  }

  async function remove(entry: PlanEntry): Promise<void> {
    try {
      await api.delete(`/plan/${encodeURIComponent(entry.id)}`);
      await load();
    } catch {
      error = t('module.recipes.planSaveFailed', 'Could not save the meal.');
    }
  }

  const range = $derived(`${dayLabel(monday, locale, 'short')} – ${dayLabel(addDays(monday, 6), locale, 'short')}`);
</script>

<div class="planner">
  <div class="nav">
    <button type="button" class="tap" aria-label={t('module.recipes.prevWeek', 'Previous week')} onclick={() => (monday = addDays(monday, -7))}>‹</button>
    <strong data-value>{range}</strong>
    <button type="button" class="tap" aria-label={t('module.recipes.nextWeek', 'Next week')} onclick={() => (monday = addDays(monday, 7))}>›</button>
    <Button onclick={() => (monday = mondayOf(today))}>{t('module.recipes.thisWeek', 'This week')}</Button>
  </div>

  {#if error}<p role="alert" class="err">{error}</p>{/if}

  {#if form && canEdit}
    <form class="plan-form" aria-label={t('module.recipes.planMeal', 'Plan a meal')} onsubmit={submit}>
      <label>{t('module.recipes.recipe', 'Recipe')}
        <select value={form.recipeId} required onchange={(e) => pickRecipe(e.currentTarget.value)}>
          <option value="" disabled>{t('module.recipes.chooseRecipe', 'Choose a recipe')}</option>
          {#each recipes as r (r.id)}<option value={r.id} data-user>{r.title}</option>{/each}
        </select>
      </label>
      <label>{t('module.recipes.date', 'Date')}<input type="date" required bind:value={form.date} /></label>
      <label>{t('module.recipes.slot', 'Meal')}
        <select bind:value={form.slot}>
          {#each SLOTS as s (s)}<option value={s}>{t(SLOT_LABEL[s][0], SLOT_LABEL[s][1])}</option>{/each}
        </select>
      </label>
      <label>{t('module.recipes.servings', 'Servings')}<input type="number" min="1" max="50" bind:value={form.servings} /></label>
      <label>{t('module.recipes.note', 'Note')}<input bind:value={form.note} maxlength="500" /></label>
      <div class="row">
        <Button type="submit" variant="primary" {busy} data-edit>{t('module.recipes.save', 'Save')}</Button>
        <Button onclick={closeForm}>{t('module.recipes.cancel', 'Cancel')}</Button>
      </div>
    </form>
  {/if}

  {#if canEdit && !narrow && recipes.length > 0}
    <ul class="tray" aria-label={t('module.recipes.tray', 'Drag a recipe onto a day')}>
      {#each recipes as r (r.id)}
        <li class="rcard" draggable="true" data-recipe-card={r.id} ondragstart={(e) => dragStart(e, r.id)} data-user>{r.title}</li>
      {/each}
    </ul>
  {/if}

  <div class="week" data-layout={narrow ? 'list' : 'grid'}>
    {#each days as day (day)}
      <section class="day" data-day={day} class:today={day === today} aria-label={dayLabel(day, locale)} ondragover={(e) => canEdit && e.preventDefault()} ondrop={(e) => canEdit && dropOn(e, day)}>
        <h3 data-value>{dayLabel(day, locale, narrow ? 'long' : 'short')}</h3>
        <ul>
          {#each entries.filter((e) => e.date === day) as e (e.id)}
            <li class="entry" data-entry={e.id}>
              <span class="slot">{t(SLOT_LABEL[e.slot][0], SLOT_LABEL[e.slot][1])}</span>
              <button type="button" class="title" onclick={() => navigate({ view: 'recipe', id: e.recipeId })} data-user>{e.recipeTitle}</button>
              <span class="meta"><span data-value>×{e.servings}</span> <UserChip id={e.createdBy} name={nameOf(e.createdBy)} size="sm" /></span>
              {#if canEdit}
                <button type="button" class="tap" data-edit aria-label={t('module.recipes.editMeal', 'Edit meal')} onclick={() => (form = { id: e.id, recipeId: e.recipeId, date: e.date, slot: e.slot, servings: e.servings, note: e.note ?? '' })}>✎</button>
                <button type="button" class="tap" data-edit aria-label={t('module.recipes.removeMeal', 'Remove meal')} onclick={() => void remove(e)}>×</button>
              {/if}
            </li>
          {/each}
        </ul>
        {#if canEdit}
          <button type="button" class="tap add" data-add data-edit aria-label={t('module.recipes.addMeal', 'Add a meal on {day}', { day: dayLabel(day, locale) })} onclick={() => openNew(day)}>+</button>
        {/if}
      </section>
    {/each}
  </div>
</div>

<style>
  .planner { display: grid; gap: 0.6rem; }
  .tray { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .rcard { padding: 0.3rem 0.7rem; border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); cursor: grab; background: var(--db-surface, #fff); }
  .nav { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .week[data-layout='grid'] { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0.5rem; }
  .week[data-layout='list'] { display: grid; gap: 0.5rem; }
  .day { border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); padding: 0.5rem; display: grid; gap: 0.3rem; align-content: start; background: var(--db-surface, #fff); }
  .day.today { border: 2px solid var(--db-accent); }
  h3 { margin: 0; font-size: 1em; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3rem; }
  .entry { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; }
  .slot { font-size: 0.8em; color: var(--db-muted, #4a5260); }
  .title { font: inherit; text-align: start; background: transparent; border: 0; padding: 0; color: var(--db-fg, #15181d); cursor: pointer; text-decoration: underline; min-height: 44px; flex: 1 1 6rem; }
  .meta { display: inline-flex; align-items: center; gap: 0.3rem; }
  .tap { font: inherit; min-width: 44px; min-height: 44px; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6); background: transparent; color: var(--db-fg, #15181d); cursor: pointer; }
  .add { justify-self: start; }
  .tap:focus-visible, .title:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .plan-form { display: grid; gap: 0.5rem; padding: 0.8rem; border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); background: var(--db-surface, #fff); max-width: 30rem; }
  .plan-form label { display: grid; gap: 0.2rem; font-weight: 600; }
  select, input { font: inherit; min-height: 44px; padding: 0.3rem 0.6rem; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); }
  .row { display: flex; gap: 0.5rem; }
  .err { margin: 0; padding-left: 0.5em; border-left: 3px solid var(--db-crit); }
  @media (pointer: fine) and (min-width: 641px) { .tap { min-width: 2.25rem; min-height: 2.25rem; } .title { min-height: 2.25rem; } }
</style>
