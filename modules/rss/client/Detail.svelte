<script lang="ts">
  // Reader list: every headline with its summary (plain text), the original link (new tab), mark read and read later.
  // Starts from the snapshot, then loads the full list (up to 100) with the caller's own read state.
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty, InlineError } from '@dash/ui';
  import type { ItemsData, Settings, Snapshot } from '../manifest.js';
  import { accepts, imageSrc, relativeTime, safeLink } from './format.js';

  let { data, level, isOwner, t, api, params, close }: DetailProps<Snapshot, Settings> = $props();

  type Entry = ItemsData['items'][number];

  let now = $state(new Date());
  $effect(() => {
    const timer = setInterval(() => (now = new Date()), 60_000);
    return () => clearInterval(timer);
  });

  let loaded = $state.raw<ItemsData | null>(null);
  let loadFailed = $state(false);
  let attempt = $state(0);
  let actionFailed = $state(false);
  let queued = $state.raw<ReadonlySet<string>>(new Set());

  // Caller-scoped: on a shared page (not the owner) the snapshot is all there is.
  $effect(() => {
    if (!isOwner) return;
    void attempt;
    let live = true;
    api
      .get<ItemsData>('/items')
      .then((d) => {
        if (!live) return;
        loadFailed = false;
        if (accepts(loaded, d)) loaded = d;
      })
      .catch(() => {
        if (live) loadFailed = true;
      });
    return () => {
      live = false;
    };
  });

  const fromSnapshot = $derived<Entry[]>(
    data && !data.needsSetup ? data.items.map((i) => ({ ...i, link: null })) : [],
  );
  const entries = $derived(loaded ? loaded.items : fromSnapshot);
  const brokenFeeds = $derived((loaded?.feeds ?? []).filter((f) => f.error));
  const needsSetup = $derived(data?.needsSetup === true);

  async function markRead(id: string): Promise<void> {
    if (!isOwner) return;
    actionFailed = false;
    try {
      const res = await api.post<ItemsData>('/read', { ids: [id] });
      if (accepts(loaded, res)) loaded = res;
    } catch {
      actionFailed = true;
    }
  }

  async function later(id: string): Promise<void> {
    actionFailed = false;
    try {
      await api.post('/later', { id });
      queued = new Set([...queued, id]);
    } catch {
      actionFailed = true;
    }
  }
</script>

<section class="rss-detail">
  {#if needsSetup}
    <Empty text={t('m.rss.notSetUp', 'Not set up yet')} />
  {:else}
    {#if brokenFeeds.length > 0}
      <p class="warn" role="status">
        {t('m.rss.feedErrors', 'Some feeds could not be loaded:')}
        {#each brokenFeeds as f, i (f.url)}{i > 0 ? ', ' : ' '}<span data-user>{f.title || f.url}</span>{/each}
      </p>
    {/if}
    {#if loadFailed && !loaded}<InlineError message={t('m.rss.loadFailed', 'Could not load the full list.')} onretry={() => { attempt++; }} />{/if}
    {#if actionFailed}<InlineError message={t('m.rss.actionFailed', 'That did not work. Try again.')} />{/if}
    {#if entries.length === 0}
      <Empty text={t('m.rss.empty', 'No headlines yet')} />
    {:else}
      <ol>
        {#each entries as e (e.id)}
          {@const read = e.read}
          {@const src = imageSrc(e.imageHash, true)}
          {@const href = safeLink(e.link)}
          <li class:read class:picked={params['item'] === e.id}>
            {#if src}<img {src} alt="" width="96" height="72" loading="lazy" decoding="async" />{/if}
            <article>
              <h3>
                {#if !read}<span class="dot" aria-hidden="true"></span><span class="sr">{t('m.rss.unread', 'Unread')}</span>{/if}
                <span data-user>{e.title}</span>
              </h3>
              <p class="meta"><span data-user>{e.feedTitle}</span>{#if e.publishedAt} · {relativeTime(e.publishedAt, now, t)}{/if}</p>
              {#if e.summary}<p class="summary" data-user>{e.summary}</p>{/if}
              <p class="actions">
                {#if href}
                  <a {href} target="_blank" rel="noopener noreferrer" onclick={() => void markRead(e.id)}>{t('m.rss.original', 'Open original')}</a>
                {/if}
                {#if isOwner && !read}
                  <Button onclick={() => void markRead(e.id)}>{t('m.rss.markRead', 'Mark read')}</Button>
                {/if}
                {#if level === 'edit' && isOwner && href}
                  <Button data-edit disabled={queued.has(e.id)} onclick={() => void later(e.id)}>
                    {queued.has(e.id) ? t('m.rss.saved', 'Saved for later') : t('m.rss.later', 'Read later')}
                  </Button>
                {/if}
              </p>
            </article>
          </li>
        {/each}
      </ol>
    {/if}
  {/if}
  <Button onclick={() => close()}>{t('m.rss.close', 'Close')}</Button>
</section>

<style>
  .rss-detail {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  p,
  h3 {
    margin: 0;
  }
  ol {
    display: grid;
    gap: 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
  }
  li.picked {
    outline: 2px solid var(--db-accent);
    outline-offset: 4px;
  }
  img {
    flex: none;
    border-radius: var(--db-radius, 4px);
    object-fit: cover;
  }
  article {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  h3 {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    font-size: 1rem;
  }
  li.read h3 {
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
  .meta {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
  .summary {
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  a {
    color: var(--db-accent);
  }
  .warn {
    color: var(--db-warn, var(--db-fg));
  }
</style>
