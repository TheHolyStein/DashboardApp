<script lang="ts">
  // Quote typeset large, or the picture with an optional caption overlay. Nothing here is interactive:
  // the shell's tile frame opens the detail pane. Images always come from this module's own /img route.
  import type { TileProps } from '@dash/contract';
  import type { Settings, Snapshot } from '../manifest.js';

  let { data, size, settings, stale, t }: TileProps<Snapshot, Settings> = $props();

  const fit = $derived(settings?.fit === 'contain' ? 'contain' : 'cover');
  const caption = $derived(settings?.showCaption !== false);
  const big = $derived(size.w >= 4 && size.h >= 3);
  const src = $derived(data && data.kind !== 'quote' ? `/api/m/daily/img/${big ? data.imageHash : data.thumbHash}` : '');
</script>

<section class:stale class="daily">
  {#if data?.kind === 'quote'}
    <figure class="quote">
      <blockquote data-user>{data.text}</blockquote>
      <figcaption data-user>{data.author}</figcaption>
    </figure>
  {:else if data}
    <img {src} alt={data.title} style:object-fit={fit} loading="lazy" decoding="async" />
    {#if caption}
      <p class="cap"><span data-user>{data.title}</span></p>
    {/if}
  {:else}
    <p class="empty">{t('m.daily.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .daily {
    position: relative;
    block-size: 100%;
    inline-size: 100%;
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .quote {
    margin: 0;
    padding: 0.5rem 0.75rem;
    text-align: center;
  }
  blockquote {
    margin: 0;
    font-size: clamp(1rem, 2.4vw + 0.6rem, 2rem);
    line-height: 1.3;
    font-family: Georgia, 'Times New Roman', serif;
    text-wrap: balance;
  }
  figcaption {
    margin-block-start: 0.5rem;
    opacity: 0.8;
  }
  figcaption::before {
    content: '\2014\00a0';
  }
  img {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
  }
  .cap {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    margin: 0;
    padding: 0.5rem 0.75rem;
    color: #fff;
    background: var(--db-scrim, rgb(0 0 0 / 0.65));
    font-size: 0.85rem;
  }
  .stale {
    opacity: 0.7;
  }
</style>
