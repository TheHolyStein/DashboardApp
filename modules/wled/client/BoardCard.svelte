<script lang="ts">
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, Icon } from '@dash/ui';
  import type { Patch } from '../manifest.js';
  import type { Target } from './model.js';
  import BrightnessSlider from './BrightnessSlider.svelte';
  import ColorWheel from './ColorWheel.svelte';
  import EffectPicker from './EffectPicker.svelte';

  // Controls for one group or one board. Effects and the board's own presets exist only for single boards.
  let {
    target,
    fx = 0,
    canEdit,
    api,
    t,
    onapply,
  }: { target: Target; fx?: number; canEdit: boolean; api: ModuleApi; t: Translate; onapply: (target: Target, patch: Patch) => void } = $props();

  let more = $state(false);
  let presets = $state.raw<Array<{ id: number; name: string }> | null>(null);
  let presetsFailed = $state(false);

  const controls = $derived(canEdit && target.reachable);
  const status = $derived(
    !target.reachable ? t('m.wled.offline', 'Offline') : target.on === 'all' ? t('m.wled.on', 'On') : target.on === 'some' ? t('m.wled.some', 'Some on') : t('m.wled.off', 'Off'),
  );

  function toggleMore(): void {
    more = !more;
    if (more && target.kind === 'board' && presets === null) {
      api
        .get<Array<{ id: number; name: string }>>(`/boards/${encodeURIComponent(target.id)}/presets`)
        .then((list) => (presets = list))
        .catch(() => {
          presetsFailed = true;
        });
    }
  }
</script>

<article class="card" class:offline={!target.reachable}>
  <header>
    <Icon name={target.icon} size={22} />
    <h4><span data-user>{target.name}</span></h4>
    <span class="status">{status}</span>
  </header>

  {#if canEdit}
    <div class="row">
      <Button
        variant={target.on === 'all' ? 'primary' : 'ghost'}
        disabled={!target.reachable}
        aria-pressed={target.on === 'all' ? 'true' : target.on === 'some' ? 'mixed' : 'false'}
        data-edit
        onclick={() => onapply(target, { on: target.on === 'none' })}
      >{target.on === 'none' ? t('m.wled.turnOn', 'Turn on') : t('m.wled.turnOff', 'Turn off')}</Button>
    </div>
    <BrightnessSlider value={target.bri || 128} label={t('m.wled.brightness', 'Brightness')} disabled={!controls} onchange={(bri) => onapply(target, { bri })} />
    <ColorWheel color={target.color} label={t('m.wled.color', 'Colour')} disabled={!controls} onchange={(color) => onapply(target, { color })} />
    {#if target.kind === 'board'}
      <Button aria-expanded={more} disabled={!target.reachable} onclick={toggleMore}>{t('m.wled.more', 'Effects and presets')}</Button>
      {#if more}
        <EffectPicker boardId={target.id} current={fx} {api} {t} disabled={!controls} onpick={(f) => onapply(target, { fx: f })} />
        <section class="presets" aria-label={t('m.wled.boardPresets', 'Board presets')}>
          {#if presetsFailed}
            <p role="alert">{t('m.wled.presetsFailed', 'Could not load the presets.')}</p>
          {:else if presets === null}
            <p role="status">{t('m.wled.loading', 'Loading')}</p>
          {:else if presets.length === 0}
            <p>{t('m.wled.noPresets', 'This board has no presets saved.')}</p>
          {:else}
            <ul>
              {#each presets as p (p.id)}
                <li><Button disabled={!controls} data-edit onclick={() => onapply(target, { ps: p.id })}><span data-user>{p.name}</span></Button></li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}
    {/if}
  {:else if target.reachable}
    <p class="read"><span data-value>{Math.round((target.bri / 255) * 100)}%</span></p>
  {/if}
</article>

<style>
  .card { display: grid; gap: 0.6rem; padding: 0.75rem; border: var(--db-border); border-radius: var(--db-radius); background: var(--db-surface); color: var(--db-fg); min-width: 0; }
  .card.offline { opacity: 0.8; }
  header { display: flex; align-items: center; gap: 0.5rem; }
  h4 { margin: 0; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--db-font-heading); }
  .status { color: var(--db-muted); }
  .row { display: flex; gap: 0.5rem; }
  .presets ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.25rem; }
  p { margin: 0; color: var(--db-muted); }
</style>
