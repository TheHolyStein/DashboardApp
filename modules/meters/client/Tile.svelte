<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import { Empty, formatRelative } from '@dash/ui';
  import type { Snapshot } from '../manifest.js';
  import { formatMilli } from './format.js';

  let { data, t, locale, size }: TileProps<Snapshot> = $props();

  // A clock for the age display only; the server never sees it.
  const now = $derived(data ? new Date() : new Date(0));
  const shown = $derived((data?.meters ?? []).slice(0, size.h >= 2 ? 6 : 1));
</script>

<section>
  {#if !data}
    <p>{t('m.meters.loading', 'Loading')}</p>
  {:else if data.meters.length === 0}
    <Empty text={t('m.meters.empty', 'No meters yet')} />
  {:else}
    <ul>
      {#each shown as m (m.id)}
        <li>
          <span data-user>{m.name}</span>
          {#if m.latestAt !== null && m.latestMilli !== null}
            <span data-value>{formatMilli(m.latestMilli, locale)} {m.unit}</span>
            <span data-value>{formatRelative(m.latestAt, now, t)}</span>
            {#if m.monthMilli !== null}
              <span>{t('m.meters.thisMonth', 'This month')} <span data-value>~{formatMilli(m.monthMilli, locale)} {m.unit}</span></span>
            {/if}
          {:else}
            <span>{t('m.meters.noReading', 'No reading yet')}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 0.4em; }
  li { display: flex; flex-wrap: wrap; gap: 0.1em 0.75em; align-items: baseline; }
</style>
