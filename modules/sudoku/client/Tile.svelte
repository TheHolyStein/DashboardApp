<script lang="ts">
  // Sudoku tile: today's status per difficulty and the fastest solver of the household.
  import type { TileProps } from '@dash/contract';
  import type { Snapshot } from '../manifest.js';
  import { DIFFICULTIES } from '../manifest.js';
  import { mmss } from './model.js';

  let { data, t, size }: TileProps<Snapshot> = $props();

  const labels = $derived({
    easy: t('m.sudoku.easy', 'Easy'),
    medium: t('m.sudoku.medium', 'Medium'),
    hard: t('m.sudoku.hard', 'Hard'),
  });
  const compact = $derived(size.h < 2);
</script>

<section class="sudoku">
  <h3>{t('m.sudoku.title', 'Sudoku')}</h3>
  {#if data}
    <ul>
      {#each DIFFICULTIES as d (d)}
        {@const s = data.mine[d]}
        {@const top = data.board[d][0]}
        <li>
          <span class="level">{labels[d]}</span>
          {#if s.state === 'solved'}
            <span class="state"><span data-value>{mmss(s.solvedSec ?? s.elapsedSec)}</span></span>
          {:else if s.state === 'started'}
            <span class="state"><span data-value>{s.filled}/{s.blanks}</span></span>
          {:else}
            <span class="state">{t('m.sudoku.new', 'New')}</span>
          {/if}
          {#if top && !compact}
            <span class="top">{t('m.sudoku.fastest', 'Fastest')} <span data-user>{top.name}</span> <span data-value>{mmss(top.seconds)}</span></span>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('m.sudoku.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
  }
  .level {
    font-weight: 600;
    min-width: 4.5em;
  }
  .top {
    color: var(--db-muted, inherit);
    font-size: 0.85em;
  }
</style>
