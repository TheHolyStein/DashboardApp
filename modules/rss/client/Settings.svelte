<script lang="ts">
  // Instance settings: feed rows (address, title, a test button), how many headlines, images and summaries.
  import type { SettingsProps } from '@dash/contract';
  import { Button, Field } from '@dash/ui';
  import type { FeedSetting, Settings } from '../manifest.js';

  type TestResult = { ok: true; title: string; count: number } | { ok: false };

  let { value, onChange, api, t }: SettingsProps<Settings> = $props();

  const MAX_FEEDS = 10;

  const current = $derived<Settings>({
    feeds: value?.feeds ?? [],
    count: value?.count ?? 8,
    showImages: value?.showImages ?? false,
    showSummary: value?.showSummary ?? true,
  });

  let results = $state<Record<number, TestResult | 'busy'>>({});

  const setFeeds = (feeds: FeedSetting[]): void => onChange({ ...current, feeds });
  const patchFeed = (i: number, patch: Partial<FeedSetting>): void =>
    setFeeds(current.feeds.map((f, j) => (j === i ? { ...f, ...patch } : f)));

  async function test(i: number): Promise<void> {
    const feed = current.feeds[i];
    if (!feed) return;
    results[i] = 'busy';
    try {
      const res = await api.post<{ ok: boolean; title: string; count: number }>('/test', { url: feed.url });
      results[i] = res.ok ? { ok: true, title: res.title, count: res.count } : { ok: false };
      if (res.ok && feed.title.trim() === '') patchFeed(i, { title: res.title.slice(0, 80) });
    } catch {
      results[i] = { ok: false };
    }
  }

  function remove(i: number): void {
    results = {};
    setFeeds(current.feeds.filter((_, j) => j !== i));
  }
</script>

<div class="rss-settings">
  <fieldset>
    <legend>{t('m.rss.feeds', 'Feeds')}</legend>
    {#each current.feeds as feed, i (i)}
      {@const result = results[i]}
      <div class="row">
        <Field label={t('m.rss.feedUrl', 'Feed address')}>
          {#snippet children({ describedBy, invalid })}
            <input
              type="url"
              value={feed.url}
              maxlength="500"
              placeholder="https://"
              aria-describedby={describedBy}
              aria-invalid={invalid}
              oninput={(e) => {
                results = {};
                patchFeed(i, { url: e.currentTarget.value });
              }}
            />
          {/snippet}
        </Field>
        <Field label={t('m.rss.feedTitle', 'Name')}>
          {#snippet children({ describedBy, invalid })}
            <input type="text" value={feed.title} maxlength="80" aria-describedby={describedBy} aria-invalid={invalid} oninput={(e) => patchFeed(i, { title: e.currentTarget.value })} />
          {/snippet}
        </Field>
        <Button busy={result === 'busy'} onclick={() => void test(i)}>{t('m.rss.test', 'Test')}</Button>
        <Button onclick={() => remove(i)}>{t('m.rss.remove', 'Remove')}</Button>
        <p class="result" role="status">
          {#if result && result !== 'busy'}
            {#if result.ok}
              {t('m.rss.found', 'Feed found:')} <strong data-user>{result.title}</strong>, <span data-value>{result.count}</span> {t('m.rss.items', 'items')}
            {:else}
              {t('m.rss.notAFeed', 'This address could not be read as a feed.')}
            {/if}
          {/if}
        </p>
      </div>
    {/each}
    {#if current.feeds.length < MAX_FEEDS}
      <Button onclick={() => setFeeds([...current.feeds, { url: '', title: '' }])}>{t('m.rss.addFeed', 'Add a feed')}</Button>
    {/if}
  </fieldset>

  <Field label={t('m.rss.count', 'Headlines on the tile')}>
    {#snippet children({ describedBy, invalid })}
      <input
        type="number"
        min="1"
        max="30"
        step="1"
        value={current.count}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        onchange={(e) => onChange({ ...current, count: Math.min(30, Math.max(1, Math.round(Number(e.currentTarget.value)) || 8)) })}
      />
    {/snippet}
  </Field>
  <label><input type="checkbox" checked={current.showImages} onchange={(e) => onChange({ ...current, showImages: e.currentTarget.checked })} /> {t('m.rss.showImages', 'Show images')}</label>
  <label><input type="checkbox" checked={current.showSummary} onchange={(e) => onChange({ ...current, showSummary: e.currentTarget.checked })} /> {t('m.rss.showSummary', 'Show summaries')}</label>
</div>

<style>
  .rss-settings {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  fieldset {
    display: grid;
    gap: 0.75rem;
    border: 1px solid var(--db-border-color, currentColor);
    border-radius: var(--db-radius, 4px);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;
  }
  .result {
    flex-basis: 100%;
    margin: 0;
    color: var(--db-muted);
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
</style>
