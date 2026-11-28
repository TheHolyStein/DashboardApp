<script lang="ts">
  // Newest headlines with feed name, relative time and an unread dot (and a thumbnail when the instance shows images).
  // A headline click marks it read and opens the detail pane on that item. On a shared page (not the owner) the
  // headlines are plain text: read state is the owner's, shown read-only from the snapshot.
  import type { TileProps } from '@dash/contract';
  import { untrack } from 'svelte';
  import type { ItemsData, Settings, Snapshot } from '../manifest.js';
  import { accepts, imageSrc, relativeTime } from './format.js';

  let { data, settings, size, isOwner, t, api, openDetail, stale }: TileProps<Snapshot, Settings> = $props();

  let now = $state(new Date());
  $effect(() => {
    const timer = setInterval(() => (now = new Date()), 60_000);
    return () => clearInterval(timer);
  });

  // {epoch, rev, data} is the single source of truth: pushes and the answer of a read call are applied only when not older.
  let held = $state.raw<Snapshot | undefined>(untrack(() => data));
  $effect(() => {
    const incoming = data;
    if (incoming && accepts(untrack(() => held), incoming)) held = incoming;
  });
  let failed = $state(false);

  const needsSetup = $derived(held?.needsSetup === true);
  const items = $derived(held && !held.needsSetup ? held.items : undefined);
  const roomy = $derived(size.h >= 3);
  const shown = $derived((items ?? []).slice(0, Math.max(1, Math.min(settings?.count ?? 8, size.h * 2))));
  const showImages = $derived(settings?.showImages === true && size.w >= 3);

  async function open(id: string, read: boolean): Promise<void> {
    failed = false;
    if (!read) {
      try {
        const res = await api.post<ItemsData>('/read', { ids: [id] });
        const current = held;
        if (current && !current.needsSetup && accepts(current, res)) {
          const readIds = new Set(res.items.filter((i) => i.read).map((i) => i.id));
          held = { epoch: res.epoch, rev: res.rev, items: current.items.map((i) => ({ ...i, read: i.read || readIds.has(i.id) })) };
        }
      } catch {
        failed = true; // a rejected promise in a handler is not caught by a boundary
      }
    }
    openDetail({ item: id });
  }
</script>

<div class="rss" class:stale>
  {#if needsSetup}
    <p class="hint">{isOwner ? t('m.rss.setup', 'Open settings to add feeds') : t('m.rss.notSetUp', 'Not set up yet')}</p>
  {:else if items}
    {#if items.length === 0}
      <p class="hint">{t('m.rss.empty', 'No headlines yet')}</p>
    {:else}
      <ul>
        {#each shown as item (item.id)}
          {@const read = item.read}
          {@const src = showImages ? imageSrc(item.imageHash, true) : null}
          <li class:read>
            {#if src}<img {src} alt="" width="48" height="48" loading="lazy" decoding="async" />{/if}
            <div class="text">
              {#if isOwner}
                <button type="button" class="headline" onclick={() => void open(item.id, item.read)}>
                  {#if !read}<span class="dot" aria-hidden="true"></span><span class="sr">{t('m.rss.unread', 'Unread')}</span>{/if}
                  <span data-user>{item.title}</span>
                </button>
              {:else}
                <span class="headline plain">
                  {#if !read}<span class="dot" aria-hidden="true"></span><span class="sr">{t('m.rss.unread', 'Unread')}</span>{/if}
                  <span data-user>{item.title}</span>
                </span>
              {/if}
              <span class="meta"><span data-user>{item.feedTitle}</span>{#if item.publishedAt} · {relativeTime(item.publishedAt, now, t)}{/if}</span>
              {#if roomy && item.summary}<span class="summary" data-user>{item.summary}</span>{/if}
            </div>
          </li>
        {/each}
      </ul>
      {#if failed}<p class="hint" role="alert">{t('m.rss.markFailed', 'Could not mark as read.')}</p>{/if}
    {/if}
  {:else}
    <p class="hint">{t('m.rss.loading', 'Loading')}</p>
  {/if}
</div>

<style>
  .rss {
    container-type: inline-size;
    width: 100%;
    height: 100%;
    overflow: hidden;
    color: var(--db-fg);
  }
  p {
    margin: 0;
  }
  ul {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    min-width: 0;
  }
  img {
    flex: none;
    border-radius: var(--db-radius, 4px);
    object-fit: cover;
  }
  .text {
    display: grid;
    min-width: 0;
  }
  .headline {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 600;
    line-height: 1.25;
    text-align: start;
    cursor: pointer;
  }
  .headline.plain {
    cursor: default;
  }
  .headline:focus-visible {
    outline: 2px solid var(--db-focus, currentColor);
    outline-offset: 2px;
  }
  li.read .headline {
    font-weight: 400;
    color: var(--db-muted);
  }
  .dot {
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--db-accent);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .meta,
  .summary {
    color: var(--db-muted);
    font-size: 0.8rem;
  }
  .summary {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .hint {
    color: var(--db-muted);
  }
</style>
