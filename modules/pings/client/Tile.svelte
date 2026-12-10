<script lang="ts">
  // Pings tile. At the minimum size only the summary shows ("3 of 4 up"); from two rows up every target gets a line.
  // Nothing here is interactive: the shell's tile frame opens the detail pane.
  import type { TileProps } from '@dash/contract';
  import { Icon } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, size, t, locale, stale }: TileProps<Snapshot, Settings> = $props();

  const targets = $derived(data?.targets ?? []);
  const upCount = $derived(targets.filter((x) => x.up === true).length);
  const downCount = $derived(targets.filter((x) => x.up === false).length);
  const roomy = $derived(size.h >= 2);
  const number = $derived(new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }));
  const state = (up: boolean | null): string =>
    up === true ? t('m.pings.up', 'Up') : up === false ? t('m.pings.down', 'Down') : t('m.pings.checking', 'Checking');
</script>

<div class="pings" class:stale>
  {#if !data}
    <p class="muted">{t('m.pings.loading', 'Loading')}</p>
  {:else if targets.length === 0}
    <p class="muted">{t('m.pings.empty', 'No targets to check')}</p>
  {:else}
    <p class="summary" class:bad={downCount > 0}>
      <Icon name={downCount > 0 ? 'warn' : 'ok'} size={20} />
      {t('m.pings.summary', '{up} of {total} up', { up: upCount, total: targets.length })}
    </p>
    {#if roomy}
      <ul>
        {#each targets as target (target.id)}
          <li class:down={target.up === false}>
            <Icon name={target.icon} size={16} />
            <span class="name" data-user>{target.name}</span>
            <span class="state">{state(target.up)}</span>
            {#if target.ms !== null}<span class="muted" data-value>{number.format(target.ms)} ms</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .pings {
    container-type: inline-size;
    display: grid;
    gap: 0.35rem;
    align-content: start;
    width: 100%;
    height: 100%;
    overflow: hidden;
    color: var(--db-fg);
  }
  p {
    margin: 0;
  }
  .summary {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-family: var(--db-font-display);
    font-size: 1.1rem;
  }
  .summary :global(.icon) {
    color: var(--db-accent);
  }
  .bad :global(.icon) {
    color: var(--db-warn, var(--db-accent));
  }
  .muted {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
  ul {
    display: grid;
    gap: 0.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow: hidden;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    font-size: 0.9rem;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .state {
    font-weight: 600;
  }
  .down .state {
    text-decoration: underline;
  }
</style>
