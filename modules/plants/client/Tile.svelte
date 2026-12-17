<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import { serial } from '@dash/ui';
  import type { Snapshot } from '../manifest.js';
  import { statusOf } from './status.js';

  let { data, stale, level, isOwner, t, api }: TileProps<Snapshot> = $props();

  const thirsty = $derived((data?.plants ?? []).filter((p) => p.waterDays <= 0));
  let failed = $state(false);

  const water = serial(async (id: string): Promise<void> => {
    failed = false;
    try {
      await api.post(`/plants/${id}/water`);
    } catch {
      failed = true;
    }
  });
</script>

<section class:stale>
  {#if !data}
    <p>{t('m.plants.loading', 'Loading')}</p>
  {:else if data.plants.length === 0}
    <p>{t('m.plants.none', 'No plants yet')}</p>
  {:else if thirsty.length === 0}
    <p>{t('m.plants.happy', 'All plants are happy')}</p>
  {:else}
    <ul>
      {#each thirsty as p (p.id)}
        {@const s = statusOf(p.waterDays)}
        <li>
          <span data-user>{p.name}</span>
          <span data-value>
            {s.kind === 'overdue' ? t('m.plants.overdueBy', 'overdue by {n} d', { n: s.n }) : t('m.plants.dueToday', 'due today')}
          </span>
          {#if level === 'edit' && isOwner}
            <button type="button" data-edit onclick={() => void water(p.id)}>{t('m.plants.watered', 'Watered')}</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if failed}<p role="alert">{t('m.plants.failed', 'Could not save.')}</p>{/if}
</section>

<style>
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.25rem; }
  li { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; }
  [data-value] { color: var(--db-muted); font-size: 0.85em; }
  button { min-height: 2rem; cursor: pointer; }
  @media (pointer: coarse) { button { min-height: 44px; min-width: 44px; } }
  button:focus-visible { outline: 2px solid var(--db-accent); outline-offset: 2px; }
</style>
