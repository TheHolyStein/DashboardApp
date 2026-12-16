<script lang="ts">
  // Reading tile: the books being read with a progress bar each, and the progress toward the yearly goal.
  import type { TileProps } from '@dash/contract';
  import { Empty } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, size, t, locale }: TileProps<Snapshot, Settings> = $props();

  const number = $derived(new Intl.NumberFormat(locale));
  const shown = $derived((data?.reading ?? []).slice(0, size.h >= 3 ? 5 : size.h === 2 ? 2 : 1));
  const pct = (cur: number, total: number): number => (total > 0 ? Math.min(100, Math.round((cur / total) * 100)) : 0);
</script>

<section class="reading">
  <h3>{t('m.reading.title', 'Reading')}</h3>
  {#if data}
    {#if shown.length === 0}
      <Empty text={t('m.reading.nothing', 'No book in progress.')} />
    {:else}
      <ul>
        {#each shown as b (b.id)}
          <li>
            <span class="name" data-user>{b.title}</span>
            <progress max={b.totalPages} value={b.currentPage} aria-label={t('m.reading.progress', 'Reading progress')}></progress>
            <span class="meta"><span data-value>{number.format(b.currentPage)}/{number.format(b.totalPages)}</span> <span data-value>{pct(b.currentPage, b.totalPages)}%</span></span>
          </li>
        {/each}
      </ul>
    {/if}
    {#if data.goal > 0 && size.h >= 2}
      <p class="goal">
        {t('m.reading.goalLabel', 'Goal {year}', { year: data.year })}:
        <span data-value>{data.finishedThisYear}/{data.goal}</span>
        <progress max={data.goal} value={Math.min(data.finishedThisYear, data.goal)} aria-label={t('m.reading.goalProgress', 'Books finished toward the yearly goal')}></progress>
      </p>
    {/if}
  {:else}
    <p>{t('m.reading.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .reading { height: 100%; overflow: auto; min-height: 0; color: var(--db-fg); font-family: var(--db-font-body); }
  h3 { margin: 0 0 0.25rem; font-family: var(--db-font-heading); font-size: 1rem; }
  p { margin: 0.2rem 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
  li { display: grid; gap: 0.1rem; }
  .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { color: var(--db-muted); font-size: 0.85em; }
  progress { width: 100%; height: 0.55rem; accent-color: var(--db-accent); }
  .goal { display: grid; gap: 0.15rem; }
</style>
