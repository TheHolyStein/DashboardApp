<script lang="ts">
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Empty, InlineError } from '@dash/ui';
  import type { Outage } from '../manifest.js';
  import { formatDateTime, formatDuration } from './format.js';

  let { api, t, locale, timeZone, updatedAt }: { api: ModuleApi; t: Translate; locale: string; timeZone: string; updatedAt: string | null } = $props();

  let outages = $state.raw<Outage[] | undefined>();
  let failed = $state(false);
  let attempt = $state(0);

  // Reload when a new snapshot arrives (an outage may have opened or closed); a new minute is often enough but the list is tiny.
  $effect(() => {
    void updatedAt;
    void attempt;
    let live = true;
    api.get<Outage[]>('/outages').then(
      (o) => {
        if (!live) return;
        outages = o;
        failed = false;
      },
      () => {
        if (live) failed = true;
      },
    );
    return () => {
      live = false;
    };
  });

  const until = $derived(updatedAt ? Date.parse(updatedAt) : 0);
</script>

<section aria-labelledby="net-outages">
  <h4 id="net-outages">{t('m.network.outages', 'Outages')}</h4>
  {#if failed}<InlineError message={t('m.network.outagesFailed', 'Could not load the outage list.')} onretry={() => void attempt++} />{/if}
  {#if outages && outages.length === 0}
    <Empty text={t('m.network.noOutages', 'No outages recorded.')} />
  {:else if outages}
    <ul class="outages">
      {#each outages as o (o.start)}
        <li>
          <span data-value>{formatDateTime(o.start, locale, timeZone)}</span>
          {#if o.end}
            <span class="muted" data-value>{formatDuration(Date.parse(o.end) - Date.parse(o.start), locale)}</span>
          {:else}
            <span class="muted">{t('m.network.ongoing', 'ongoing')}</span>
            {#if until}<span class="muted" data-value>{formatDuration(until - Date.parse(o.start), locale)}</span>{/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .outages { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.25rem; }
  .outages li { display: flex; gap: 0.75rem; flex-wrap: wrap; }
  .muted { color: var(--db-muted); }
</style>
