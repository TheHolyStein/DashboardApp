<script lang="ts">
  import { untrack } from 'svelte';
  import type { TileProps } from '@dash/contract';
  import { Button, Empty, InlineError, serial } from '@dash/ui';
  import type { DecisionResult, Snapshot } from '../manifest.js';
  import ResultView from './ResultView.svelte';
  import { newest } from './results.js';

  let { data, stale, level, isOwner, t, api, locale, timeZone }: TileProps<Snapshot> = $props();

  const canEdit = $derived(level === 'edit' && isOwner);
  // The answer to my own click shows at once; the pushed snapshot (same result) follows. The fresher one is shown.
  let mine = $state.raw<DecisionResult | undefined>(undefined);
  let failed = $state(false);
  const shown = $derived(newest(data?.results[0], mine));
  const firstPick = $derived(data?.lists.find((l) => l.kind === 'pick'));

  const act = serial(async (path: string, body?: object): Promise<void> => {
    failed = false;
    try {
      const res = await api.post<DecisionResult>(path, body);
      untrack(() => (mine = newest(mine, res)));
    } catch {
      failed = true;
    }
  });
</script>

<section class:stale>
  <h3>{t('m.decider.title', 'Decider')}</h3>
  {#if shown}
    <ResultView result={shown} {t} {locale} {timeZone} />
  {:else if data}
    <Empty text={t('m.decider.none', 'Nothing decided yet')} />
  {:else}
    <p>{t('m.decider.loading', 'Loading')}</p>
  {/if}
  {#if canEdit}
    <div class="quick" data-edit>
      <Button size="sm" onclick={() => void act('/roll', { notation: 'd6' })}>{t('m.decider.d6', 'd6')}</Button>
      <Button size="sm" onclick={() => void act('/coin')}>{t('m.decider.coin', 'Coin')}</Button>
      {#if firstPick}
        <Button size="sm" onclick={() => void act(`/lists/${firstPick.id}/pick`)}><span data-user>{firstPick.name}</span></Button>
      {/if}
    </div>
    {#if failed}<InlineError message={t('m.decider.failed', 'Could not decide. Try again.')} />{/if}
  {/if}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 0.4em;
    min-height: 0;
    overflow: hidden;
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 1em;
  }
  .quick {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4em;
  }
</style>
