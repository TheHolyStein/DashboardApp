<script lang="ts">
  // Scoreboard tile: the pushed snapshot only. The running game's totals (best first, leader marked), else the last winner.
  import type { TileProps } from '@dash/contract';
  import { Empty, UserChip, formatDateTime } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, t, locale, timeZone, size }: TileProps<Snapshot, Settings> = $props();

  const number = $derived(new Intl.NumberFormat(locale));
  const shown = $derived(data?.active ? data.active.players.slice(0, size.h >= 3 ? 8 : size.h === 2 ? 4 : 2) : []);
  const day = (iso: string): string => formatDateTime(iso, { locale, timeZone, style: 'date' });
</script>

<section>
  <h3>{t('m.scoreboard.title', 'Scoreboard')}</h3>
  {#if !data}
    <p>{t('m.scoreboard.loading', 'Loading')}</p>
  {:else if data.active}
    <p><span data-user>{data.active.name}</span> · <span data-value>{number.format(data.active.rounds)}</span> {t('m.scoreboard.roundsShort', 'rounds')}</p>
    <ol>
      {#each shown as p (p.key)}
        <li data-leader={p.leader ? 'true' : undefined}>
          <span data-user><UserChip id={p.userId} name={p.name} size="sm" /></span>
          <span class="name" data-user>{p.name}</span>
          {#if p.leader}<span class="badge">{t('m.scoreboard.leader', 'Leader')}</span>{/if}
          <strong data-value>{number.format(p.total)}</strong>
        </li>
      {/each}
    </ol>
  {:else if data.last}
    <p>
      <span data-user>{data.last.name}</span>: {t('m.scoreboard.won', 'won by')}
      <strong data-user>{data.last.winners.join(', ')}</strong>
      <span data-value>{day(data.last.finishedAt)}</span>
    </p>
  {:else}
    <Empty text={t('m.scoreboard.empty', 'No game yet. Open to start one.')} />
  {/if}
  {#if data && data.tallies.length > 0 && size.h >= 2}
    <p class="tallies">
      {#each data.tallies as c, i (c.id)}{i > 0 ? ' · ' : ''}<span data-user>{c.name}</span> <span data-value>{number.format(c.count)}</span>{/each}
    </p>
  {/if}
</section>

<style>
  section { color: var(--db-fg); min-width: 0; overflow: hidden; }
  h3 { margin: 0 0 0.3em; font-family: var(--db-font-heading); font-size: 1em; }
  p { margin: 0 0 0.3em; }
  ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.25em; }
  li { display: flex; align-items: center; gap: 0.5em; }
  .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  li[data-leader='true'] strong { color: var(--db-accent); }
  .badge { font-size: 0.75em; color: var(--db-accent); border: 1px solid var(--db-accent); border-radius: var(--db-radius); padding: 0 0.4em; }
  .tallies { color: var(--db-muted); font-size: 0.85em; }
</style>
