<script lang="ts">
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, Empty, InlineError } from '@dash/ui';

  type Named = { id: number; name: string };

  let {
    boardId,
    current,
    api,
    t,
    disabled = false,
    onpick,
  }: { boardId: string; current: number; api: ModuleApi; t: Translate; disabled?: boolean; onpick: (fx: number) => void } = $props();

  let effects = $state.raw<Named[] | null>(null);
  let failed = $state(false);
  let query = $state('');

  $effect(() => {
    const id = boardId;
    effects = null;
    failed = false;
    api
      .get<{ effects: Named[] }>(`/boards/${encodeURIComponent(id)}/effects`)
      .then((res) => {
        if (id === boardId) effects = res.effects;
      })
      .catch(() => {
        failed = true; // a svelte:boundary does not catch async errors
      });
  });

  const shown = $derived((effects ?? []).filter((e) => e.name.toLowerCase().includes(query.trim().toLowerCase())));
</script>

<div class="fx">
  <label>
    <span class="label">{t('m.wled.effectSearch', 'Search effects')}</span>
    <input type="search" bind:value={query} autocomplete="off" maxlength="40" {disabled} data-edit />
  </label>
  {#if failed}
    <InlineError message={t('m.wled.effectsFailed', 'Could not load the effects.')} />
  {:else if effects === null}
    <Empty text={t('m.wled.loading', 'Loading')} />
  {:else if shown.length === 0}
    <Empty text={t('m.wled.noEffects', 'No effect matches.')} />
  {:else}
    <ul aria-label={t('m.wled.effects', 'Effects')}>
      {#each shown as e (e.id)}
        <li>
          <Button size="sm" variant={e.id === current ? 'primary' : 'ghost'} aria-pressed={e.id === current} {disabled} data-edit onclick={() => onpick(e.id)}>
            <span data-user>{e.name}</span>
          </Button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .fx { display: grid; gap: 0.35rem; min-width: 0; }
  .label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  input { width: 100%; font: inherit; box-sizing: border-box; padding: 0.35rem 0.5rem; border: var(--db-border); border-radius: var(--db-radius); background: var(--db-surface); color: var(--db-fg); }
  ul { list-style: none; margin: 0; padding: 0; max-height: 10rem; overflow: auto; display: flex; flex-wrap: wrap; gap: 0.25rem; }
</style>
