<script lang="ts">
  // Pace line of one goal: done, ahead, behind or on track. Numbers are data; the words go through t().
  import type { Translate } from '@dash/contract';
  import type { SnapshotGoal } from '../manifest.js';

  let { goal, t, locale }: { goal: SnapshotGoal; t: Translate; locale: string } = $props();
  const nf = $derived(new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
</script>

{#if goal.done}
  <span class="state done">{t('m.goals.done', 'Done')}</span>
{:else if goal.delta > 0}
  <span class="state ahead">{t('m.goals.ahead', 'Ahead by')} <span data-value>{nf.format(goal.delta)}</span> <span data-user>{goal.unit}</span></span>
{:else if goal.delta < 0}
  <span class="state behind">{t('m.goals.behind', 'Behind by')} <span data-value>{nf.format(-goal.delta)}</span> <span data-user>{goal.unit}</span></span>
{:else}
  <span class="state">{t('m.goals.onTrack', 'On track')}</span>
{/if}

<style>
  .state { font-size: 0.85em; color: var(--db-muted); }
  .done, .ahead { color: var(--db-fg); }
  .behind { color: var(--db-fg); font-weight: 600; }
</style>
