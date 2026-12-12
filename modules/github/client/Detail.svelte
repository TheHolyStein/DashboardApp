<script lang="ts">
  // GitHub detail: the repo, its README excerpt as plain text, the recent history, and "read later" for editors.
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty, InlineError } from '@dash/ui';
  import type { HistoryData, ReadmeData, Settings, Snapshot } from '../manifest.js';

  let { data, level, isOwner, api, t, locale, close }: DetailProps<Snapshot, Settings> = $props();

  let readme = $state.raw<ReadmeData | undefined>();
  let history = $state.raw<HistoryData['items']>([]);
  let failed = $state(false);
  let saved = $state(false);
  let busy = $state(false);

  const number = $derived(new Intl.NumberFormat(locale));
  const key = $derived(data?.fullName);

  $effect(() => {
    if (!key) return;
    let live = true;
    Promise.all([api.get<ReadmeData>('/readme'), api.get<HistoryData>('/history')]).then(
      ([r, h]) => {
        if (!live) return;
        readme = r;
        history = h.items;
        failed = false;
      },
      () => {
        if (live) failed = true;
      },
    );
    return () => {
      live = false;
    };
  });

  async function later(): Promise<void> {
    busy = true;
    try {
      await api.post('/later', {});
      saved = true;
      failed = false;
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<section class="gh-detail">
  <h2>{t('m.github.detail', 'Repository of the day')}</h2>
  {#if !data}
    <Empty text={t('m.github.empty', 'No repository yet')} />
  {:else}
    <h3 data-user>{data.fullName}</h3>
    {#if data.description}<p data-user>{data.description}</p>{/if}
    <p>
      <span data-value>{number.format(data.stars)}</span>
      {t('m.github.stars', 'stars')}
      {#if data.language}<span data-user>{data.language}</span>{/if}
    </p>
    {#if data.topics.length > 0}<p data-user>{data.topics.join(', ')}</p>{/if}
    <p><a href={data.url} target="_blank" rel="noopener noreferrer">{t('m.github.open', 'Open on GitHub')}</a></p>
    {#if level === 'edit' && isOwner}
      <Button {busy} data-edit onclick={() => void later()}>{t('m.github.later', 'Read later')}</Button>
      {#if saved}<span role="status">{t('m.github.saved', 'Saved for later')}</span>{/if}
    {/if}
    {#if failed}<InlineError message={t('m.github.failed', 'Could not load or save.')} />{/if}
    {#if readme && readme.text}
      <h3>{t('m.github.readme', 'README')}</h3>
      <pre class="readme" data-user>{readme.text}</pre>
    {/if}
    {#if history.length > 0}
      <h3>{t('m.github.history', 'Earlier picks')}</h3>
      <ul>
        {#each history as item (item.date)}
          <li><span data-value>{item.date}</span> <a href={item.url} target="_blank" rel="noopener noreferrer" data-user>{item.fullName}</a></li>
        {/each}
      </ul>
    {/if}
  {/if}
  <Button onclick={() => close()}>{t('m.github.close', 'Close')}</Button>
</section>

<style>
  .readme {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 18rem;
    overflow: auto;
    font: inherit;
    margin: 0;
  }
</style>
