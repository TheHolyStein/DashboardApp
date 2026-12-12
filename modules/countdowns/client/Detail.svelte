<script lang="ts">
  // Countdowns detail: the owner lists, adds and removes items (the controls carry data-edit and exist only at level edit
  // for the owner). On a shared page (`isOwner` false) only the owner's snapshot is shown and no caller route is called.
  import { onMount, untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import type { ItemList, Settings, Snapshot } from '../manifest.js';
  import { countdownWords, formatDay, newer } from './format.js';

  let { data: pushed, level, isOwner, api, t, locale }: DetailProps<Snapshot, Settings> = $props();

  const canEdit = $derived(level === 'edit' && isOwner);
  const number = $derived(new Intl.NumberFormat(locale));

  // Newest snapshot wins (a late push is ignored, a new epoch always wins); the owner's list is kept apart.
  let data = $state.raw<Snapshot | undefined>(untrack(() => pushed));
  $effect.pre(() => {
    const next = pushed;
    untrack(() => {
      if (next) data = newer(data, next);
    });
  });
  let held = $state.raw<ItemList | null>(null);
  const items = $derived(held?.items ?? []);
  let loaded = $state(false);
  let failed = $state(false);
  let busy = $state(false);

  let kind = $state<'countdown' | 'birthday'>('countdown');
  let title = $state('');
  let date = $state('');
  let shared = $state(false);

  async function load(): Promise<void> {
    try {
      held = newer(held, await api.get<ItemList>('/items'));
      failed = false;
    } catch {
      failed = true; // a svelte:boundary does not catch async errors: report them here
    } finally {
      loaded = true;
    }
  }

  // serial(): adds and removals run one after another, so the list is never read and written out of order.
  let lastAction: (() => Promise<void>) | null = null;
  const retry = async (): Promise<void> => {
    await lastAction?.();
  };

  const add = serial(async (): Promise<void> => {
    lastAction = add;
    busy = true;
    failed = false;
    try {
      await api.post('/items', { kind, title, date, visibility: shared ? 'shared' : 'private' });
      title = '';
      date = '';
      await load();
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  });

  const remove = serial(async (id: string): Promise<void> => {
    lastAction = () => remove(id);
    failed = false;
    try {
      await api.delete(`/items/${id}`);
      await load();
    } catch {
      failed = true;
    }
  });

  onMount(() => {
    if (isOwner) void load();
  });
</script>

<section>
  <h2>{t('m.countdowns.detail', 'Countdowns')}</h2>

  {#if !isOwner}
    {#if data && data.items.length > 0}
      <ul>
        {#each data.items as item (item.id)}
          {@const words = countdownWords(item.days, t)}
          <li>
            <span data-user>{item.title}</span>
            <span><span data-value>{formatDay(item.date, locale)}</span></span>
            <span>
              {#if words.count === null}{words.label}{:else}<span data-value>{number.format(words.count)}</span> {words.label}{/if}
            </span>
          </li>
        {/each}
      </ul>
    {:else}
      <Empty text={t('m.countdowns.empty', 'Nothing coming up')} />
    {/if}
  {:else}
    {#if !loaded}
      <p>{t('m.countdowns.loading', 'Loading')}</p>
    {:else if items.length === 0}
      <Empty text={t('m.countdowns.empty', 'Nothing coming up')} />
    {:else}
      <ul>
        {#each items as item (item.id)}
          {@const words = countdownWords(item.days, t)}
          <li>
            <span data-user>{item.title}</span>
            <span><span data-value>{formatDay(item.nextDate, locale)}</span></span>
            <span>
              {#if words.count === null}{words.label}{:else}<span data-value>{number.format(words.count)}</span> {words.label}{/if}
            </span>
            {#if item.turns !== null}
              <span>{t('m.countdowns.turns', 'turns')} <span data-value>{number.format(item.turns)}</span></span>
            {/if}
            {#if !item.mine}<span>{t('m.countdowns.sharedBy', 'Shared')}</span>{/if}
            {#if canEdit && item.mine}
              <ConfirmButton size="sm" label={t('m.countdowns.delete', 'Delete')} confirmLabel={t('m.countdowns.deleteSure', 'Delete?')} ariaLabel={t('m.countdowns.deleteItem', 'Delete countdown')} onconfirm={() => remove(item.id)} />
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if canEdit}
      <form
        onsubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label>
          {t('m.countdowns.kind', 'Kind')}
          <select bind:value={kind} data-edit>
            <option value="countdown">{t('m.countdowns.kindCountdown', 'Countdown')}</option>
            <option value="birthday">{t('m.countdowns.kindBirthday', 'Birthday')}</option>
          </select>
        </label>
        <label>
          {t('m.countdowns.title', 'Title')}
          <input bind:value={title} maxlength="80" required data-edit />
        </label>
        <label>
          {kind === 'birthday' ? t('m.countdowns.birthDate', 'Birth date') : t('m.countdowns.date', 'Date')}
          <input type="date" bind:value={date} required data-edit />
        </label>
        <label>
          <input type="checkbox" bind:checked={shared} data-edit />
          {t('m.countdowns.shared', 'Show to everyone')}
        </label>
        <Button type="submit" {busy} data-edit>{t('m.countdowns.add', 'Add')}</Button>
      </form>
    {/if}
    {#if failed}<InlineError message={t('m.countdowns.failed', 'Could not save.')} onretry={retry} />{/if}
  {/if}
</section>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25em 0.75em;
    align-items: baseline;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5em;
    align-items: end;
    margin-top: 1em;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.2em;
  }
</style>
