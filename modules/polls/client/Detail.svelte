<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty, InlineError, serial } from '@dash/ui';
  import { MAX_OPEN_POLLS, type PollList, type Snapshot } from '../manifest.js';
  import PollCard from './PollCard.svelte';

  let { data, level, isOwner, api, t, locale, timeZone }: DetailProps<Snapshot> = $props();

  let list = $state.raw<PollList | null>(null);
  let failed = $state(false);
  let busy = $state(false);

  let question = $state('');
  let optionText = $state('');
  let multiple = $state(false);
  let anonymous = $state(false);
  let allowAdd = $state(false);
  let closesIn = $state('');
  let formError = $state(false);

  // Voting only needs level view (the caller's own state); creating, closing and deleting need edit.
  const canEdit = $derived(level === 'edit' && isOwner);
  const options = $derived(optionText.split('\n').map((s) => s.trim()).filter(Boolean));
  const open = $derived((list?.polls ?? []).filter((p) => p.open));
  const closed = $derived((list?.polls ?? []).filter((p) => !p.open));

  async function load(): Promise<void> {
    try {
      list = (await api.get('/polls')) as PollList;
      failed = false;
    } catch {
      failed = true;
    }
  }
  onMount(() => void load());
  $effect(() => {
    const rev = data?.rev;
    untrack(() => {
      if (rev !== undefined && list && list.rev !== rev) void load();
    });
  });

  const run = serial(async (fn: () => Promise<unknown>): Promise<boolean> => {
    busy = true;
    try {
      const res = await fn();
      if (res) list = res as PollList;
      failed = false;
      return true;
    } catch {
      failed = true;
      void load();
      return false;
    } finally {
      busy = false;
    }
  });

  async function create(): Promise<void> {
    formError = false;
    if (!question.trim() || options.length < 2 || options.length > 10) {
      formError = true;
      return;
    }
    const ok = await run(() =>
      api.post('/polls', {
        question: question.trim(),
        options,
        multiple,
        anonymous,
        allowAdd,
        closesInMin: closesIn ? Number(closesIn) : null,
      }),
    );
    if (ok) {
      question = '';
      optionText = '';
      multiple = anonymous = allowAdd = false;
      closesIn = '';
    }
  }
</script>

<section class="detail">
  <h2>{t('m.polls.title', 'Polls')}</h2>
  {#if failed}<InlineError message={t('m.polls.failed', 'Could not save.')} onretry={() => void load()} />{/if}

  {#if canEdit && list && open.length >= MAX_OPEN_POLLS}
    <p role="status" data-edit>{t('m.polls.cap', 'There are too many open polls. Close or delete one to start another.')}</p>
  {:else if canEdit}
    <form
      class="create"
      data-edit
      onsubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <h3>{t('m.polls.new', 'New poll')}</h3>
      <label>{t('m.polls.question', 'Question')}<input bind:value={question} maxlength="200" required /></label>
      <label>
        {t('m.polls.optionsLabel', 'Options, one per line (2 to 10)')}
        <textarea bind:value={optionText} rows="4"></textarea>
      </label>
      <label class="row"><input type="checkbox" bind:checked={multiple} />{t('m.polls.allowMultiple', 'Allow several answers')}</label>
      <label class="row"><input type="checkbox" bind:checked={anonymous} />{t('m.polls.makeAnonymous', 'Anonymous votes')}</label>
      <label class="row"><input type="checkbox" bind:checked={allowAdd} />{t('m.polls.allowAdd', 'Voters may add options')}</label>
      <label>
        {t('m.polls.closesIn', 'Closes')}
        <select bind:value={closesIn}>
          <option value="">{t('m.polls.never', 'When I close it')}</option>
          <option value="60">{t('m.polls.in1h', 'In 1 hour')}</option>
          <option value="1440">{t('m.polls.in1d', 'In 1 day')}</option>
          <option value="4320">{t('m.polls.in3d', 'In 3 days')}</option>
          <option value="10080">{t('m.polls.in1w', 'In 1 week')}</option>
        </select>
      </label>
      {#if formError}<p role="alert">{t('m.polls.formError', 'Add a question and 2 to 10 different options.')}</p>{/if}
      <Button type="submit" {busy}>{t('m.polls.create', 'Create poll')}</Button>
    </form>
  {/if}

  {#if !list}
    <p>{t('m.polls.loading', 'Loading')}</p>
  {:else}
    {#if open.length === 0}<Empty text={t('m.polls.empty', 'No open polls.')} />{/if}
    <div class="stack">
      {#each open as poll (poll.id)}
        <PollCard
          {poll} {canEdit} {busy} {locale} {timeZone} {t}
          onvote={(ids) => void run(() => api.post(`/polls/${poll.id}/vote`, { optionIds: ids }))}
          onadd={(label) => void run(() => api.post(`/polls/${poll.id}/options`, { label }))}
          onclose={() => void run(() => api.post(`/polls/${poll.id}/close`))}
          ondelete={() => void run(async () => { await api.delete(`/polls/${poll.id}`); return load().then(() => undefined); })}
        />
      {/each}
    </div>
    {#if closed.length > 0}
      <h3>{t('m.polls.closedHeading', 'Closed polls')}</h3>
      <div class="stack">
        {#each closed as poll (poll.id)}
          <PollCard
            {poll} {canEdit} {busy} {locale} {timeZone} {t}
            onvote={() => {}}
            onadd={() => {}}
            onclose={() => {}}
            ondelete={() => void run(async () => { await api.delete(`/polls/${poll.id}`); return load().then(() => undefined); })}
          />
        {/each}
      </div>
    {/if}
  {/if}
</section>

<style>
  .detail { color: var(--db-fg); display: grid; gap: var(--db-gap); }
  h2, h3 { margin: 0; font-family: var(--db-font-heading); }
  .stack { display: grid; gap: var(--db-gap); }
  .create { display: grid; gap: 0.5em; padding: 0.7em; border: 1px solid var(--db-border-color); border-radius: var(--db-radius); background: var(--db-surface); }
  label { display: grid; gap: 0.2em; }
  label.row { display: flex; align-items: center; gap: 0.5em; min-height: 2.2em; }
  input:focus-visible, textarea:focus-visible, select:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  @media (pointer: coarse) { input:not([type='checkbox']), select { min-height: 44px; } }
</style>
