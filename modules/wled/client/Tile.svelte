<script lang="ts">
  import type { TileProps } from '@dash/contract';
  import { Icon } from '@dash/ui';
  import type { Patch, Settings, Snapshot } from '../manifest.js';
  import BrightnessSlider from './BrightnessSlider.svelte';
  import { createOptimistic } from './optimistic.svelte.js';
  import { tileTargets, type Target } from './model.js';

  let { data, level, isOwner, settings, api, t }: TileProps<Snapshot, Settings> = $props();

  const opt = createOptimistic(() => data);
  const targets = $derived(tileTargets(opt.view, settings));
  const canEdit = $derived(level === 'edit' && isOwner);
  let error = $state(false);

  async function send(target: Target, patch: Patch): Promise<void> {
    error = false;
    const token = opt.apply(target.boardIds, patch);
    try {
      const res = await api.post<{ ok: string[]; failed: string[] }>('/apply', { target: target.id, patch });
      opt.settle(res.ok, token);
      if (res.failed.length > 0) {
        opt.revert(res.failed, token);
        error = true;
      }
    } catch {
      opt.revert(target.boardIds, token); // a svelte:boundary does not catch async errors
      error = true;
    }
  }

  const statusOf = (target: Target): string =>
    !target.reachable ? t('m.wled.offline', 'Offline') : target.on === 'all' ? t('m.wled.on', 'On') : target.on === 'some' ? t('m.wled.some', 'Some on') : t('m.wled.off', 'Off');
</script>

<section class="wl">
  {#if !data || data.boards.length === 0}
    <p class="hint">
      {#if !data}{t('m.wled.loading', 'Loading')}{:else if canEdit}{t('m.wled.setup', 'Open settings to set up')}{:else}{t('m.wled.notSetUp', 'Not set up yet')}{/if}
    </p>
  {:else}
    <ul class="targets">
      {#each targets as target (target.id)}
        <li class="item">
          {#if canEdit}
            <button
              type="button"
              class="tgt"
              class:lit={target.on === 'all'}
              class:some={target.on === 'some'}
              class:offline={!target.reachable}
              disabled={!target.reachable}
              aria-pressed={target.on === 'all' ? 'true' : target.on === 'some' ? 'mixed' : 'false'}
              data-edit
              onclick={() => void send(target, { on: target.on === 'none' })}
            >
              <Icon name={target.icon} size={24} />
              <span class="name" data-user>{target.name}</span>
              <span class="state">{statusOf(target)}</span>
              {#if !target.reachable}<span class="badge">{t('m.wled.offlineBadge', 'No connection')}</span>{/if}
            </button>
          {:else}
            <div class="tgt" class:lit={target.on === 'all'} class:some={target.on === 'some'} class:offline={!target.reachable}>
              <Icon name={target.icon} size={24} />
              <span class="name" data-user>{target.name}</span>
              <span class="state">{statusOf(target)}</span>
              {#if !target.reachable}<span class="badge">{t('m.wled.offlineBadge', 'No connection')}</span>{/if}
            </div>
          {/if}
          {#if canEdit && settings?.showBrightness && target.reachable}
            <BrightnessSlider value={target.bri || 128} label={t('m.wled.brightnessOf', 'Brightness')} onchange={(bri) => void send(target, { bri })} />
          {/if}
        </li>
      {/each}
    </ul>
    {#if error}<p class="err" role="alert">{t('m.wled.failed', 'Could not reach every light.')}</p>{/if}
  {/if}
</section>

<style>
  .wl { container-type: inline-size; width: 100%; height: 100%; color: var(--db-fg); }
  .targets { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(6.5rem, 1fr)); gap: var(--db-gap, 0.5rem); height: 100%; align-content: stretch; }
  .item { display: grid; gap: 0.25rem; min-width: 0; align-content: stretch; }
  .tgt {
    font: inherit; color: inherit; text-align: start; min-width: 0; height: 100%; box-sizing: border-box;
    display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 0.1rem 0.5rem;
    padding: 0.5rem 0.65rem; border: var(--db-border); border-radius: var(--db-radius); background: var(--db-surface);
  }
  button.tgt { cursor: pointer; }
  .tgt.lit { border: 2px solid var(--db-accent); }
  .tgt.some { border: 2px dashed var(--db-accent); }
  .tgt.offline { opacity: 0.7; }
  button.tgt:disabled { cursor: not-allowed; }
  button.tgt:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .state { grid-column: 2; color: var(--db-muted); }
  .badge { grid-column: 1 / -1; border: 1px solid var(--db-warn); border-radius: var(--db-radius); padding: 0 0.35rem; justify-self: start; font-size: 0.85em; }
  .hint, .err { margin: 0; }
  @container (max-width: 12rem) { .state { display: none; } .tgt { grid-template-columns: auto; justify-items: center; } }
</style>
