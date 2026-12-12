<script lang="ts">
  // Meal plan: Monday to Sunday. A 7-column grid on wide screens, a day list with "+" per day on narrow ones.
  import { onMount, untrack } from 'svelte';
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, ConfirmButton, InlineError, UserChip } from '@dash/ui';
  import { nutritionTotals, type Totals } from './nutrition.js';
  import { addDays, fmtNum, dayLabel, isDate, localToday, mondayOf, SLOTS, type PlanEntry, type RecipeCard, type Slot } from './store.svelte.js';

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

  type LeftoverRow = { day: string; servings: number };
  // `leftover` is true when editing a leftover entry itself (it has no leftovers of its own).
  type Form = { id: string | null; recipeId: string; date: string; slot: Slot; servings: number; note: string; leftover: boolean; leftovers: LeftoverRow[] };
  const MAX_LEFTOVERS = 3;

  const today = untrack(() => localToday(timeZone, now()));
  let monday = $state(mondayOf(untrack(() => (isDate(params['date']) ? (params['date'] as string) : today))));
  let entries = $state<PlanEntry[]>([]);
  let recipes = $state<RecipeCard[]>([]);
  let narrow = $state(false);
  let form = $state<Form | null>(null);
  let error = $state('');
  let busy = $state(false);
  let confirmId = $state<string | null>(null);
  let seq = 0;

  const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  const totals = $derived(nutritionTotals(entries));
  const groupOf = (e: PlanEntry): string => e.leftoverOf ?? e.id;
  /** A small stable palette index per cooked meal; its leftovers share it. */
  const hue = (e: PlanEntry): number => [...groupOf(e)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 6, 0);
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
    form = { id: null, recipeId, date, slot: 'dinner', servings: recipe?.servings ?? 2, note: '', leftover: false, leftovers: [] };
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

  // The tray's button plans for today when this week shows it, else for the week's Monday.
  const trayDay = (): string => (days.includes(today) ? today : monday);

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

  let lastAction: (() => Promise<void>) | null = null;
  const retry = async (): Promise<void> => {
    await lastAction?.();
  };

  const leftoverBody = (f: Form): LeftoverRow[] =>
    f.leftover ? [] : f.leftovers.filter((l) => isDate(l.day)).map((l) => ({ day: l.day, servings: Math.min(50, Math.max(1, Math.round(l.servings) || 1)) }));
  function addLeftover(): void {
    if (!form || form.leftovers.length >= MAX_LEFTOVERS) return;
    const last = form.leftovers[form.leftovers.length - 1]?.day ?? form.date;
    form.leftovers.push({ day: isDate(last) ? addDays(last, 1) : '', servings: form.servings });
  }

  async function submit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    lastAction = () => submit(e);
    if (!form || form.recipeId === '' || busy) return;
    busy = true;
    error = '';
    const f = form;
    const servings = Math.min(50, Math.max(1, Math.round(f.servings) || 1));
    try {
      if (f.id === null) {
        const body: Record<string, unknown> = { recipeId: f.recipeId, date: f.date, slot: f.slot, servings };
        if (f.note.trim() !== '') body['note'] = f.note.trim();
        if (leftoverBody(f).length > 0) body['leftovers'] = leftoverBody(f);
        await api.post('/plan', body);
      } else {
        const body: Record<string, unknown> = { date: f.date, slot: f.slot, servings, note: f.note.trim() === '' ? null : f.note.trim() };
        if (!f.leftover) body['leftovers'] = leftoverBody(f);
        await api.patch(`/plan/${encodeURIComponent(f.id)}`, body);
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
    // Removing a cooked meal also removes its leftovers: ask once.
    if ((entry.leftovers?.length ?? 0) > 0 && confirmId !== entry.id) {
      confirmId = entry.id;
      return;
    }
    confirmId = null;
    lastAction = () => remove(entry);
    error = '';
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
    <Button size="icon" aria-label={t('module.recipes.prevWeek', 'Previous week')} onclick={() => (monday = addDays(monday, -7))}>‹</Button>
    <strong data-value>{range}</strong>
    <Button size="icon" aria-label={t('module.recipes.nextWeek', 'Next week')} onclick={() => (monday = addDays(monday, 7))}>›</Button>
    <Button onclick={() => (monday = mondayOf(today))}>{t('module.recipes.thisWeek', 'This week')}</Button>
  </div>

  {#if error}<InlineError message={error} onretry={retry} />{/if}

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
      {#if !form.leftover}
        <fieldset class="leftovers">
          <legend>{t('module.recipes.alsoEat', 'Also eat on…')}</legend>
          {#each form.leftovers as l, i (i)}
            <div class="row" data-leftover-row>
              <input type="date" required min={addDays(form.date, 1)} max={addDays(form.date, 7)} bind:value={l.day} aria-label={t('module.recipes.leftoverDay', 'Leftovers day')} />
              <input type="number" min="1" max="50" bind:value={l.servings} aria-label={t('module.recipes.leftoverServings', 'Leftover servings')} />
              <Button size="icon" aria-label={t('module.recipes.removeLeftover', 'Remove this day')} onclick={() => form?.leftovers.splice(i, 1)}>×</Button>
            </div>
          {/each}
          {#if form.leftovers.length < MAX_LEFTOVERS}
            <Button onclick={addLeftover} data-add-leftover>{t('module.recipes.addLeftoverDay', 'Add a day')}</Button>
          {/if}
          <small>{t('module.recipes.leftoverHint', 'Up to 3 days, within a week after the meal. They add no shopping needs; the meal is bought for all servings.')}</small>
        </fieldset>
      {/if}
      <div class="row">
        <Button type="submit" variant="primary" {busy} data-edit>{t('module.recipes.save', 'Save')}</Button>
        <Button onclick={closeForm}>{t('module.recipes.cancel', 'Cancel')}</Button>
      </div>
    </form>
  {/if}

  {#if canEdit && !narrow && recipes.length > 0}
    <ul class="tray" aria-label={t('module.recipes.tray', 'Pick a recipe, or drag it onto a day')}>
      {#each recipes as r (r.id)}
        <li class="rcard" draggable="true" data-recipe-card={r.id} ondragstart={(e) => dragStart(e, r.id)}><button type="button" class="rbtn" data-user onclick={() => openNew(trayDay(), r.id)}>{r.title}</button></li>
      {/each}
    </ul>
  {/if}

  <div class="week" data-layout={narrow ? 'list' : 'grid'}>
    {#each days as day (day)}
      <section class="day" data-day={day} class:today={day === today} aria-label={dayLabel(day, locale)} ondragover={(e) => canEdit && e.preventDefault()} ondrop={(e) => canEdit && dropOn(e, day)}>
        <h3 data-value>{dayLabel(day, locale, narrow ? 'long' : 'short')}</h3>
        <ul>
          {#each entries.filter((e) => e.date === day) as e (e.id)}
            <li class="entry" class:leftover={!!e.leftoverOf} data-entry={e.id} data-group={groupOf(e)} data-hue={hue(e)} data-leftover={e.leftoverOf ? '' : undefined}>
              <span class="slot">{t(SLOT_LABEL[e.slot][0], SLOT_LABEL[e.slot][1])}</span>
              {#if e.leftoverOf}<span class="mark" title={t('module.recipes.leftovers', 'Leftovers')} aria-label={t('module.recipes.leftovers', 'Leftovers')}>↺</span>{/if}
              <button type="button" class="title" onclick={() => navigate({ view: 'recipe', id: e.recipeId })} data-user>{e.recipeTitle}</button>
              <span class="meta"><span data-value>×{e.servings}</span> <UserChip id={e.createdBy} name={nameOf(e.createdBy)} size="sm" /></span>
              {#if canEdit}
                <Button size="icon" data-edit aria-label={t('module.recipes.editMeal', 'Edit meal')} onclick={() => (form = { id: e.id, recipeId: e.recipeId, date: e.date, slot: e.slot, servings: e.servings, note: e.note ?? '', leftover: !!e.leftoverOf, leftovers: (e.leftovers ?? []).map((l) => ({ day: l.day, servings: l.servings })) })}>✎</Button>
                {#if (e.leftovers?.length ?? 0) > 0}
                  <Button size="icon" data-edit aria-label={t('module.recipes.removeMeal', 'Remove meal')} onclick={() => void remove(e)}>×</Button>
                {:else}
                  <ConfirmButton size="icon" data-edit label="×" ariaLabel={t('module.recipes.removeMeal', 'Remove meal')} onconfirm={() => remove(e)} />
                {/if}
                {#if confirmId === e.id}
                  <span class="confirm" role="alert">{t('module.recipes.removeWithLeftovers', 'This also removes its leftover days.')}
                    <Button size="sm" variant="danger" data-confirm-remove onclick={() => void remove(e)}>{t('module.recipes.confirmRemove', 'Remove all')}</Button>
                    <Button size="sm" onclick={() => (confirmId = null)}>{t('module.recipes.cancel', 'Cancel')}</Button>
                  </span>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
        {@render totalsLine(totals.days.get(day), 'day')}
        {#if canEdit}
          <span class="add"><Button size="icon" data-add data-edit aria-label={t('module.recipes.addMeal', 'Add a meal on {day}', { day: dayLabel(day, locale) })} onclick={() => openNew(day)}>+</Button></span>
        {/if}
      </section>
    {/each}
  </div>
  <div class="week-total" data-week-total>
    <strong>{t('module.recipes.weekTotal', 'Week total')}</strong>
    {@render totalsLine(totals.week, 'week')}
  </div>
</div>

{#snippet totalsLine(tot: Totals | undefined, scope: string)}
  {#if tot}
    <p class="totals" data-totals={scope}>
      <span data-value>{fmtNum(Math.round(tot.kcal), locale)} {t('module.recipes.kcal', 'kcal')}</span>
      <span data-value>{t('module.recipes.protein', 'P')} {fmtNum(Math.round(tot.proteinG), locale)} g</span>
      <span data-value>{t('module.recipes.carbs', 'C')} {fmtNum(Math.round(tot.carbsG), locale)} g</span>
      <span data-value>{t('module.recipes.fat', 'F')} {fmtNum(Math.round(tot.fatG), locale)} g</span>
      {#if tot.partial}<span class="partial" data-partial title={t('module.recipes.partialHint', 'A planned meal has no nutrition values.')}>{t('module.recipes.partial', 'partial')}</span>{/if}
    </p>
  {/if}
{/snippet}

<style>
  .planner { display: grid; gap: 0.6rem; }
  .tray { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .rbtn { font: inherit; color: inherit; background: transparent; border: 0; cursor: pointer; min-height: 44px; padding: 0 0.7rem; }
  .rbtn:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  .rcard { padding: 0; border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); cursor: grab; background: var(--db-surface, #fff); }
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
  .add { justify-self: start; }
  .plan-form { display: grid; gap: 0.5rem; padding: 0.8rem; border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); background: var(--db-surface, #fff); max-width: 30rem; }
  .plan-form label { display: grid; gap: 0.2rem; font-weight: 600; }
  select, input { font: inherit; min-height: 44px; padding: 0.3rem 0.6rem; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); }
  .row { display: flex; gap: 0.5rem; }
  .leftovers { display: grid; gap: 0.4rem; border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); padding: 0.5rem; }
  .leftovers small { color: var(--db-muted, #4a5260); }
  .entry { border-inline-start: 4px solid transparent; padding-inline-start: 0.3rem; }
  .entry[data-hue='0'] { border-inline-start-color: #1d4ed8; }
  .entry[data-hue='1'] { border-inline-start-color: #b45309; }
  .entry[data-hue='2'] { border-inline-start-color: #047857; }
  .entry[data-hue='3'] { border-inline-start-color: #9d174d; }
  .entry[data-hue='4'] { border-inline-start-color: #6d28d9; }
  .entry[data-hue='5'] { border-inline-start-color: #0e7490; }
  .entry.leftover { border-inline-start-style: dashed; }
  .mark { font-weight: 700; }
  .confirm { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; }
  .totals { margin: 0; display: flex; flex-wrap: wrap; gap: 0.2rem 0.5rem; font-size: 0.85em; color: var(--db-muted, #4a5260); }
  .partial { border: 1px solid currentColor; border-radius: 999px; padding: 0 0.4em; font-size: 0.85em; }
  .week-total { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.5rem; }
  @media (pointer: fine) and (hover: hover) and (min-width: 641px) { .title { min-height: 2.25rem; } }
</style>
