<script lang="ts">
  // GitHub repo of the day. Nothing here is interactive: the shell's tile frame opens the detail pane.
  import type { TileProps } from '@dash/contract';
  import { Icon } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, size, t, locale, stale }: TileProps<Snapshot, Settings> = $props();

  const number = $derived(new Intl.NumberFormat(locale));
  const roomy = $derived(size.h >= 3);
</script>

<div class="gh" class:stale>
  {#if !data}
    <p class="muted">{t('m.github.empty', 'No repository yet')}</p>
  {:else}
    <h3 data-user>{data.fullName}</h3>
    {#if data.description}<p class="desc" data-user>{data.description}</p>{/if}
    <p class="meta">
      <span><Icon name="ok" size={14} /> <span data-value>{number.format(data.stars)}</span> {t('m.github.stars', 'stars')}</span>
      {#if data.language}<span data-user>{data.language}</span>{/if}
    </p>
    {#if roomy && data.topics.length > 0}
      <ul class="topics">
        {#each data.topics as topic (topic)}<li data-user>{topic}</li>{/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .gh {
    container-type: inline-size;
    display: grid;
    gap: 0.35rem;
    align-content: start;
    width: 100%;
    height: 100%;
    overflow: hidden;
    color: var(--db-fg);
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 1rem;
    overflow-wrap: anywhere;
  }
  .desc {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .muted {
    opacity: 0.8;
  }
  .topics {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .topics li {
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 0 0.5rem;
    font-size: 0.8rem;
  }
  .stale {
    opacity: 0.85;
  }
</style>
