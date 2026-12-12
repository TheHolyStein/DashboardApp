<script lang="ts">
  // Full picture (or the quote), credit, a link to the source and the last 30 items. View-only: no edit controls.
  import type { DetailProps } from '@dash/contract';
  import { Button, InlineError, formatDateTime } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, api, t, locale, close }: DetailProps<Snapshot, Settings> = $props();

  let history = $state.raw<Snapshot[]>([]);
  let failed = $state(false);
  let attempt = $state(0);

  const kind = $derived(data?.kind);
  $effect(() => {
    void attempt;
    if (!kind) return;
    let live = true;
    api.get<Snapshot[]>('/history', { kind }).then(
      (h) => {
        if (!live) return;
        history = h;
        failed = false;
      },
      () => {
        if (live) failed = true; // a rejected promise is not caught by a boundary: show it ourselves
      },
    );
    return () => {
      live = false;
    };
  });

  const safeLink = (u: string): boolean => /^https:\/\//.test(u);
  // Calendar days, not instants: formatted in UTC on purpose.
  const day = (iso: string): string => formatDateTime(`${iso}T00:00:00Z`, { locale, timeZone: 'UTC', style: 'date' });
</script>

<section class="detail">
  <h2>{t('m.daily.detail', 'Daily')}</h2>
  {#if data?.kind === 'quote'}
    <figure>
      <blockquote data-user>{data.text}</blockquote>
      <figcaption data-user>{data.author}</figcaption>
    </figure>
    <p><span data-value>{day(data.date)}</span></p>
  {:else if data}
    <img class="full" src={`/api/m/daily/img/${data.imageHash}`} alt={data.title} decoding="async" />
    <h3 data-user>{data.title}</h3>
    <p><span data-user>{data.credit}</span></p>
    <p><span data-value>{day(data.date)}</span></p>
    {#if safeLink(data.sourceUrl)}
      <p><a href={data.sourceUrl} target="_blank" rel="noopener noreferrer">{t('m.daily.source', 'View source')}</a></p>
    {/if}
  {:else}
    <p>{t('m.daily.loading', 'Loading')}</p>
  {/if}

  {#if history.length > 0}
    <h3>{t('m.daily.history', 'Recent')}</h3>
    <ul class="strip">
      {#each history as item (item.date)}
        <li>
          {#if item.kind === 'quote'}
            <span data-user>{item.text}</span>
          {:else}
            <img src={`/api/m/daily/img/${item.thumbHash}`} alt={item.title} loading="lazy" width="96" height="72" />
          {/if}
          <small data-value>{day(item.date)}</small>
        </li>
      {/each}
    </ul>
  {:else if failed}
    <InlineError message={t('m.daily.historyFailed', 'Could not load the history.')} onretry={() => void attempt++} />
  {/if}
  <Button onclick={() => close()}>{t('m.daily.close', 'Close')}</Button>
</section>

<style>
  .full {
    max-inline-size: 100%;
    block-size: auto;
    border-radius: 0.5rem;
  }
  .strip {
    display: flex;
    gap: 0.75rem;
    overflow-x: auto;
    padding: 0;
    list-style: none;
  }
  .strip li {
    flex: 0 0 auto;
    inline-size: 6rem;
    display: grid;
    gap: 0.25rem;
  }
  .strip img {
    inline-size: 6rem;
    block-size: 4.5rem;
    object-fit: cover;
    border-radius: 0.25rem;
  }
  .strip span {
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: 0.75rem;
  }
</style>
