<script lang="ts">
  import { onMount } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { Empty } from '@dash/ui';
  import type { Snapshot } from '../manifest.js';
  import { areaLabel, daysUntil, dueWords, formatDay, todayIn } from './format.js';

  let { data, t, locale, timeZone }: TileProps<Snapshot> = $props();

  // The snapshot holds due dates; "days left" is computed against the viewer's own today, refreshed every minute.
  let clock = $state(new Date());
  onMount(() => {
    const id = setInterval(() => (clock = new Date()), 60_000);
    return () => clearInterval(id);
  });
  const today = $derived(todayIn(clock, timeZone));
  const rows = $derived((data?.tasks ?? []).slice(0, 3).map((x) => ({ ...x, days: daysUntil(today, x.nextDue) })));
</script>

<section>
  <h3>{t('m.maintenance.title', 'Maintenance')}</h3>
  {#if !data}
    <p>{t('m.maintenance.loading', 'Loading')}</p>
  {:else if rows.length === 0}
    <Empty text={t('m.maintenance.empty', 'No maintenance tasks yet')} />
  {:else}
    <ul>
      {#each rows as row (row.id)}
        {@const area = areaLabel(row.area, t)}
        <li class:overdue={row.days < 0}>
          <span data-user>{row.title}</span>
          <span class="meta">
            {#if area.user}<span data-user>{area.text}</span>{:else}{area.text}{/if}
            · {dueWords(row.days, t)}
            · <span data-value>{formatDay(row.nextDue, locale)}</span>
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 0.25em;
    min-height: 0;
    overflow: hidden;
  }
  h3 {
    margin: 0;
    font-size: 1em;
  }
  p {
    margin: 0;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.3em;
    overflow: hidden;
  }
  li {
    display: flex;
    flex-direction: column;
    padding-inline-start: 0.5em;
    border-inline-start: 3px solid transparent;
  }
  li.overdue {
    border-inline-start-color: var(--db-crit);
    font-weight: 600;
  }
  .meta {
    color: var(--db-muted);
    font-size: 0.85em;
    font-weight: 400;
  }
</style>
