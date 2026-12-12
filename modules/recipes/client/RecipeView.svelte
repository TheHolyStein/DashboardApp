<script lang="ts">
  // One recipe: servings stepper that scales the quantities live, ingredients as tickable rows for cooking, steps, nutrition.
  import { untrack } from 'svelte';
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, ChecklistRow, ConfirmButton, Empty, TagChip } from '@dash/ui';
  import { scaledLine, totalMin, uiTags, type ApiTag, type Nutrition, type Recipe } from './store.svelte.js';

  type Props = {
    api: ModuleApi;
    id: string;
    t: Translate;
    locale: string;
    tags: ApiTag[];
    canEdit: boolean;
    onedit?: () => void;
    onplan?: (recipe: Recipe) => void;
    ondelete?: () => void;
  };
  let { api, id, t, locale, tags, canEdit, onedit, onplan, ondelete }: Props = $props();

  let recipe = $state<Recipe | null>(null);
  let status = $state<'loading' | 'ready' | 'missing'>('loading');
  let servings = $state(1);
  let ticked = $state<number[]>([]);
  let seq = 0;

  $effect(() => {
    const wanted = id;
    const mine = ++seq;
    untrack(() => {
      status = 'loading';
      ticked = [];
    });
    api
      .get<Recipe>(`/recipes/${encodeURIComponent(wanted)}`)
      .then((r) => {
        if (mine !== seq) return;
        recipe = r;
        servings = r.servings;
        status = 'ready';
      })
      .catch(() => {
        if (mine === seq) status = 'missing';
      });
  });

  const factor = $derived(recipe ? servings / recipe.servings : 1);
  const time = $derived(recipe ? totalMin(recipe) : null);
  const recipeTags = $derived(uiTags(tags.filter((tag) => recipe?.tagIds.includes(tag.id))));
  const safeSource = $derived(recipe?.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl) ? recipe.sourceUrl : null);

  const FIELDS: Array<[keyof Nutrition, string, string, boolean]> = [
    ['kcal', 'module.recipes.nut.kcal', 'kcal', false],
    ['proteinG', 'module.recipes.nut.protein', 'Protein', true],
    ['carbsG', 'module.recipes.nut.carbs', 'Carbs', true],
    ['fatG', 'module.recipes.nut.fat', 'Fat', true],
    ['fiberG', 'module.recipes.nut.fiber', 'Fiber', true],
    ['sugarG', 'module.recipes.nut.sugar', 'Sugar', true],
    ['saltG', 'module.recipes.nut.salt', 'Salt', true],
  ];
  const nutrition = $derived(recipe?.nutrition ? FIELDS.filter(([k]) => typeof recipe?.nutrition?.[k] === 'number') : []);

  function step(by: number): void {
    servings = Math.min(50, Math.max(1, servings + by));
  }
  function toggle(i: number): void {
    ticked = ticked.includes(i) ? ticked.filter((x) => x !== i) : [...ticked, i];
  }
</script>

{#if status === 'loading'}
  <Empty text={t('module.recipes.loading', 'Loading')} />
{:else if status === 'missing' || !recipe}
  <Empty text={t('module.recipes.missing', 'This recipe was not found.')} />
{:else}
  <article class="recipe">
    {#if recipe.imageUrl}<img class="hero" src={recipe.imageUrl} alt="" loading="lazy" />{/if}
    <h2 data-user>{recipe.title}</h2>
    {#if recipe.description}<p class="desc" data-user>{recipe.description}</p>{/if}
    <p class="facts">
      {#if recipe.prepMin !== null}<span>{t('module.recipes.prep', 'Prep')} <span data-value>{t('module.recipes.minutes', '{n} min', { n: recipe.prepMin })}</span></span>{/if}
      {#if recipe.cookMin !== null}<span>{t('module.recipes.cook', 'Cook')} <span data-value>{t('module.recipes.minutes', '{n} min', { n: recipe.cookMin })}</span></span>{/if}
      {#if time !== null && recipe.prepMin !== null && recipe.cookMin !== null}<span>{t('module.recipes.total', 'Total')} <span data-value>{t('module.recipes.minutes', '{n} min', { n: time })}</span></span>{/if}
    </p>
    {#if recipeTags.length > 0}<div class="tags">{#each recipeTags as tag (tag.id)}<TagChip name={tag.name} color={tag.color} />{/each}</div>{/if}

    {#if nutrition.length > 0}
      <section aria-label={t('module.recipes.nutrition', 'Nutrition per serving')}>
        <h3>{t('module.recipes.nutrition', 'Nutrition per serving')}</h3>
        <ul class="nut">
          {#each nutrition as [key, tk, fb, unit] (key)}
            <li>{t(tk, fb)} <span data-value>{unit ? t('module.recipes.grams', '{n} g', { n: recipe.nutrition?.[key] ?? 0 }) : recipe.nutrition?.[key]}</span></li>
          {/each}
        </ul>
      </section>
    {/if}

    <section aria-label={t('module.recipes.ingredients', 'Ingredients')}>
      <h3>{t('module.recipes.ingredients', 'Ingredients')}</h3>
      <div class="stepper" role="group" aria-label={t('module.recipes.servings', 'Servings')}>
        <span>{t('module.recipes.servings', 'Servings')}</span>
        <Button size="icon" aria-label={t('module.recipes.fewer', 'Fewer servings')} disabled={servings <= 1} onclick={() => step(-1)}>−</Button>
        <output aria-live="polite" data-value data-servings>{servings}</output>
        <Button size="icon" aria-label={t('module.recipes.more', 'More servings')} disabled={servings >= 50} onclick={() => step(1)}>+</Button>
      </div>
      {#each recipe.ingredients as ing, i (i)}
        {#if ing.section && ing.section !== recipe.ingredients[i - 1]?.section}<h4 data-user>{ing.section}</h4>{/if}
        <ChecklistRow checked={ticked.includes(i)} label={scaledLine(ing, factor, locale)} ontoggle={() => toggle(i)} />
      {/each}
    </section>

    <section aria-label={t('module.recipes.steps', 'Steps')}>
      <h3>{t('module.recipes.steps', 'Steps')}</h3>
      <ol class="steps">
        {#each recipe.steps as s, i (i)}
          {#if s.section && s.section !== recipe.steps[i - 1]?.section}<li class="sec" data-user>{s.section}</li>{/if}
          <li data-user>{s.text}</li>
        {/each}
      </ol>
    </section>

    {#if safeSource}<p><a href={safeSource} rel="noopener noreferrer" target="_blank">{t('module.recipes.source', 'Original recipe')}</a></p>{/if}

    {#if canEdit}
      <div class="actions">
        {#if onplan}<Button variant="primary" data-edit onclick={() => recipe && onplan?.(recipe)}>{t('module.recipes.plan', 'Plan…')}</Button>{/if}
        {#if onedit}<Button data-edit onclick={() => onedit?.()}>{t('module.recipes.edit', 'Edit')}</Button>{/if}
        {#if ondelete}
          <ConfirmButton
            label={t('module.recipes.delete', 'Delete')}
            confirmLabel={t('module.recipes.confirm', 'Yes, delete')}
            ariaLabel={t('module.recipes.confirmDelete', 'Delete this recipe and its upcoming meals?')}
            onconfirm={() => ondelete?.()}
          />
        {/if}
      </div>
    {/if}
  </article>
{/if}

<style>
  .recipe { display: grid; gap: 0.75rem; max-width: 46rem; }
  h2, h3, h4, p { margin: 0; }
  .hero { width: 100%; max-height: 18rem; object-fit: cover; border-radius: var(--db-radius, 8px); }
  .facts { display: flex; flex-wrap: wrap; gap: 1rem; color: var(--db-muted, #4a5260); }
  .tags { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .nut { display: flex; flex-wrap: wrap; gap: 0.4rem 1rem; list-style: none; margin: 0; padding: 0; }
  .stepper { display: flex; align-items: center; gap: 0.6rem; margin-block: 0.4rem; }
  h4 { margin-top: 0.5rem; }
  .steps { margin: 0; padding-inline-start: 1.4rem; display: grid; gap: 0.5rem; }
  .steps .sec { list-style: none; font-weight: 600; margin-inline-start: -1.4rem; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
</style>
