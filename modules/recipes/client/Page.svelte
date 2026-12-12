<script lang="ts">
  // Full page at ?p=recipes. `params.view` picks list | recipe | edit | plan; navigate() switches.
  import { untrack } from 'svelte';
  import type { PageProps } from '@dash/contract';
  import { Button, InlineError } from '@dash/ui';
  import Editor from './Editor.svelte';
  import ImportDialog from './ImportDialog.svelte';
  import List from './List.svelte';
  import Planner from './Planner.svelte';
  import RecipeView from './RecipeView.svelte';
  import { RecipesStore, type ImportResult, type Recipe } from './store.svelte.js';

  let { level, api, t, locale, timeZone, params, navigate, users }: PageProps<unknown> = $props();

  const store = new RecipesStore(untrack(() => api));
  const canEdit = $derived(level === 'edit');
  const view = $derived(['recipe', 'edit', 'plan'].includes(params['view'] ?? '') ? (params['view'] as 'recipe' | 'edit' | 'plan') : 'list');
  const id = $derived(params['id'] ?? '');
  // The one clock of the page (plan dates are local days); the planner takes it as a prop.
  const now = (): number => Date.now();
  let removeError = $state(false);
  let importing = $state(false);
  let imported = $state<ImportResult | null>(null);

  $effect(() => void store.loadTags());

  function done(result: ImportResult): void {
    imported = result;
    importing = false;
    navigate({ view: 'edit', id: 'new' });
  }
  async function remove(): Promise<void> {
    removeError = false;
    try {
      await api.delete(`/recipes/${encodeURIComponent(id)}`);
      navigate({ view: 'list' });
    } catch {
      removeError = true;
    }
  }
</script>

<div class="page">
  <nav class="tabs" aria-label={t('module.recipes.views', 'Recipes views')}>
    <Button variant={view === 'plan' ? 'ghost' : 'primary'} aria-current={view !== 'plan' ? 'page' : undefined} onclick={() => navigate({ view: 'list' })}>{t('module.recipes.tab.recipes', 'Recipes')}</Button>
    <Button variant={view === 'plan' ? 'primary' : 'ghost'} aria-current={view === 'plan' ? 'page' : undefined} onclick={() => navigate({ view: 'plan' })}>{t('module.recipes.tab.plan', 'Meal plan')}</Button>
  </nav>

  {#if view === 'list'}
    {#if importing && canEdit}<ImportDialog {api} {t} ondone={done} oncancel={() => (importing = false)} />{/if}
    <List {api} {t} tags={store.tags} {canEdit} onopen={(rid) => navigate({ view: 'recipe', id: rid })} onnew={() => { imported = null; navigate({ view: 'edit', id: 'new' }); }} onimport={() => (importing = true)} />
  {:else if view === 'recipe'}
    <div><Button onclick={() => navigate({ view: 'list' })}>{t('module.recipes.back', 'Back')}</Button></div>
    {#if removeError}<InlineError message={t('module.recipes.deleteFailed', 'Could not delete the recipe.')} onretry={remove} />{/if}
    <RecipeView
      {api} {id} {t} {locale} tags={store.tags} {canEdit}
      onedit={() => navigate({ view: 'edit', id })}
      onplan={(r: Recipe) => navigate({ view: 'plan', plan: 'new', recipe: r.id })}
      ondelete={() => void remove()}
    />
  {:else if view === 'edit' && canEdit}
    {#key id}
      <Editor {api} {t} {locale} {store} {id} draft={id === 'new' ? imported : null} onsaved={(rid) => { imported = null; navigate({ view: 'recipe', id: rid }); }} oncancel={() => navigate(id === 'new' ? { view: 'list' } : { view: 'recipe', id })} />
    {/key}
  {:else if view === 'edit'}
    <p role="alert">{t('module.recipes.noEdit', 'You can only view recipes.')}</p>
  {:else}
    <Planner {api} {t} {locale} {timeZone} {now} {users} {canEdit} {params} {navigate} />
  {/if}
</div>

<style>
  .page { display: grid; gap: 0.8rem; padding: 0.5rem; }
  .tabs { display: flex; gap: 0.5rem; }
  @media (pointer: coarse), (max-width: 640px) { .tabs :global(button) { min-height: 44px; } }
</style>
