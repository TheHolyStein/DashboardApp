<script lang="ts">
  // The detail pane shows one recipe (`id` param); without one it lists today's meals.
  import { untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty } from '@dash/ui';
  import RecipeView from './RecipeView.svelte';
  import { RecipesStore, type Slot } from './store.svelte.js';

  type Snapshot = { today: Array<{ slot: Slot; title: string; recipeId: string }> };
  let { data, api, t, locale, params, close }: DetailProps<Snapshot> = $props();

  const store = new RecipesStore(untrack(() => api));
  const id = $derived(params['id'] ?? '');
  $effect(() => {
    if (id !== '') void store.loadTags();
  });
</script>

<section>
  {#if id !== ''}
    <RecipeView {api} {id} {t} {locale} tags={store.tags} canEdit={false} />
  {:else if data && data.today.length > 0}
    <h2>{t('module.recipes.planned', 'Planned today')}</h2>
    <ul>{#each data.today as m (m.recipeId + m.slot)}<li data-user>{m.title}</li>{/each}</ul>
  {:else}
    <Empty text={t('module.recipes.nothing', 'Nothing planned today')} />
  {/if}
  <Button onclick={() => close()}>{t('module.recipes.close', 'Close')}</Button>
</section>
