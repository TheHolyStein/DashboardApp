<script lang="ts">
  // The quote is set like an epitaph; pictures look as in the module's own tile.
  import type { TileProps } from '@dash/contract';

  type Data = { kind: 'quote'; text: string; author: string } | { kind: 'photo' | 'art'; title: string; imageHash: string; thumbHash: string };
  let { data, size, settings, stale, t }: TileProps<Data, { fit?: string; showCaption?: boolean }> = $props();

  const big = $derived(size.w >= 4 && size.h >= 3);
</script>

<section class="daily" class:stale>
  {#if data?.kind === 'quote'}
    <figure>
      <svg class="rule" viewBox="0 0 120 10" aria-hidden="true"><path d="M0 5H48M72 5H120M60 1l4 4-4 4-4-4zM52 5h1M67 5h1" /></svg>
      <blockquote class:long={data.text.length > 110} data-user>{data.text}</blockquote>
      <figcaption data-user>{data.author}</figcaption>
    </figure>
  {:else if data}
    <img src={`/api/m/daily/img/${big ? data.imageHash : data.thumbHash}`} alt={data.title} style:object-fit={settings?.fit === 'contain' ? 'contain' : 'cover'} loading="lazy" decoding="async" />
    {#if settings?.showCaption !== false}<p class="cap"><span data-user>{data.title}</span></p>{/if}
  {:else}
    <p>{t('m.daily.loading', 'Loading')}</p>
  {/if}
</section>

<style>
  .daily { position: relative; display: grid; align-items: safe center; justify-items: center; width: 100%; height: 100%; overflow: auto; scrollbar-width: none; container-type: size; }
  .stale { opacity: 0.7; }
  figure { margin: 0; text-align: center; }
  .rule { display: block; width: min(60%, 10rem); margin: 0 auto 0.25rem; fill: none; stroke: var(--db-accent); stroke-width: 0.8; }
  blockquote { margin: 0; font-family: var(--db-font-display); font-size: clamp(1.25rem, min(7cqw, 22cqh), 2.4rem); line-height: 1.15; text-wrap: balance; }
  .long { font-size: clamp(1rem, min(4.5cqw, 12cqh), 1.6rem); }
  figcaption { margin-top: 0.25rem; font-size: 0.85rem; letter-spacing: 0.2em; text-transform: uppercase; color: var(--db-muted); }
  @container (max-height: 5rem) { .rule { display: none; } }
  img { position: absolute; inset: 0; width: 100%; height: 100%; }
  .cap { position: absolute; inset: auto 0 0; margin: 0; padding: 0.4rem 0.75rem; font-size: 0.9rem; color: #fff; background: rgb(0 0 0 / 0.65); }
</style>
