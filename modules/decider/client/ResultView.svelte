<script lang="ts">
  import { formatDateTime } from '@dash/ui';
  import type { Translate } from '@dash/contract';
  import type { DecisionResult } from '../manifest.js';
  import { breakdown } from './results.js';

  let { result, t, locale, timeZone, compact = false }: { result: DecisionResult; t: Translate; locale: string; timeZone: string; compact?: boolean } = $props();

  const coinWord = $derived(result.coin === 'heads' ? t('m.decider.heads', 'Heads') : t('m.decider.tails', 'Tails'));
  const when = $derived(formatDateTime(result.at, { timeZone, locale, style: 'time' }));
</script>

<div class="result" class:compact>
  {#key result.id}
    <div class="big" role="status">
      {#if result.kind === 'dice'}
        <span data-value>{result.total}</span>
      {:else if result.kind === 'coin'}
        <span>{coinWord}</span>
      {:else}
        <span data-user>{result.text}</span>
      {/if}
    </div>
  {/key}
  <div class="meta">
    {#if result.kind === 'dice'}
      <span data-value>{result.label}</span>
      {#if result.rolls && result.rolls.length > 1 || (result.modifier ?? 0) !== 0}
        <span data-value>{breakdown(result.rolls ?? [], result.modifier ?? 0)}</span>
      {/if}
    {:else if result.kind === 'rotation'}
      <span data-user>{result.label}</span>
      <span>{t('m.decider.left', '{n} left this round', { n: String(result.remaining ?? 0) })}</span>
    {:else if result.kind === 'pick'}
      <span data-user>{result.label}</span>
    {/if}
    <span data-user>{result.by}</span>
    <span data-value>{when}</span>
  </div>
</div>

<style>
  .result {
    display: flex;
    flex-direction: column;
    gap: 0.15em;
    min-width: 0;
  }
  .big {
    font-size: 2.2em;
    font-weight: 700;
    line-height: 1.1;
    overflow-wrap: anywhere;
  }
  .compact .big {
    font-size: 1.6em;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.75em;
    color: var(--db-muted, inherit);
    font-size: 0.85em;
  }
  @media (prefers-reduced-motion: no-preference) {
    .big {
      animation: decider-roll 500ms ease-out;
    }
  }
  @keyframes decider-roll {
    0% {
      transform: rotate(-12deg) scale(0.6);
      opacity: 0;
    }
    60% {
      transform: rotate(6deg) scale(1.1);
      opacity: 1;
    }
    100% {
      transform: none;
    }
  }
</style>
