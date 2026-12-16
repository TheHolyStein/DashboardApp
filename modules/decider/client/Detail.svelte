<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import type { DecisionResult, ListFull, Snapshot } from '../manifest.js';
  import ResultView from './ResultView.svelte';
  import { newest } from './results.js';

  let { data, level, isOwner, t, api, close, locale, timeZone }: DetailProps<Snapshot> = $props();

  const canEdit = $derived(level === 'edit' && isOwner);
  const PRESETS = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', '2d6'];

  let mine = $state.raw<DecisionResult | undefined>(undefined);
  let lists = $state.raw<ListFull[]>([]);
  let loaded = $state(false);
  let failed = $state(false);
  let invalid = $state(false);
  let notation = $state('2d6+1');

  let editingId = $state<string | null>(null);
  let kind = $state<'pick' | 'rotation'>('pick');
  let name = $state('');
  let itemsText = $state('');

  const shown = $derived(newest(data?.results[0], mine));
  // Newest first; my own fresh answer is added until the snapshot carries it.
  const history = $derived.by(() => {
    const rows = data?.results ?? [];
    return mine && !rows.some((r) => r.id === mine?.id) && newest(rows[0], mine) === mine ? [mine, ...rows].slice(0, 10) : rows;
  });

  async function load(): Promise<void> {
    try {
      lists = await api.get<ListFull[]>('/lists');
    } catch {
      failed = true;
    } finally {
      loaded = true;
    }
  }
  onMount(() => void load());
  // Another screen added, changed or used a list: refresh when the shared snapshot changes.
  $effect(() => {
    void data?.results[0]?.id;
    void data?.lists;
    untrack(() => {
      if (loaded) void load();
    });
  });

  const act = serial(async (path: string, body?: object): Promise<void> => {
    failed = false;
    invalid = false;
    try {
      const res = await api.post<DecisionResult>(path, body);
      mine = newest(mine, res);
      await load();
    } catch (e) {
      if (path === '/roll') invalid = true;
      else failed = true;
      void e;
    }
  });

  const startEdit = (l: ListFull): void => {
    editingId = l.id;
    kind = l.kind;
    name = l.name;
    itemsText = l.items.join('\n');
  };
  const resetForm = (): void => {
    editingId = null;
    kind = 'pick';
    name = '';
    itemsText = '';
  };

  const save = serial(async (): Promise<void> => {
    failed = false;
    const body = { kind, name, items: itemsText.split('\n').map((s) => s.trim()).filter((s) => s !== '') };
    try {
      if (editingId) await api.put(`/lists/${editingId}`, body);
      else await api.post('/lists', body);
      resetForm();
      await load();
    } catch {
      failed = true;
    }
  });

  const remove = serial(async (id: string): Promise<void> => {
    failed = false;
    try {
      await api.delete(`/lists/${id}`);
      if (editingId === id) resetForm();
      await load();
    } catch {
      failed = true;
    }
  });
</script>

<section>
  <h2>{t('m.decider.detail', 'Decider')}</h2>
  {#if shown}
    <ResultView result={shown} {t} {locale} {timeZone} />
  {:else}
    <Empty text={t('m.decider.none', 'Nothing decided yet')} />
  {/if}

  {#if canEdit}
    <div class="tools" data-edit>
      <h3>{t('m.decider.dice', 'Dice')}</h3>
      <div class="row">
        {#each PRESETS as p (p)}
          <Button size="sm" onclick={() => void act('/roll', { notation: p })}><span data-value>{p}</span></Button>
        {/each}
      </div>
      <form
        class="row"
        onsubmit={(e) => {
          e.preventDefault();
          void act('/roll', { notation });
        }}
      >
        <label>{t('m.decider.notation', 'Notation')} <input bind:value={notation} maxlength="20" required /></label>
        <Button type="submit">{t('m.decider.roll', 'Roll')}</Button>
      </form>
      {#if invalid}<InlineError message={t('m.decider.badNotation', 'Use a form like 2d6+1 (1-20 dice, 2-1000 sides).')} />{/if}
      <Button onclick={() => void act('/coin')}>{t('m.decider.flip', 'Flip a coin')}</Button>
    </div>
  {/if}

  <h3>{t('m.decider.lists', 'Lists')}</h3>
  {#if !loaded}
    <p>{t('m.decider.loading', 'Loading')}</p>
  {:else if lists.length === 0}
    <Empty text={t('m.decider.noLists', 'No lists yet')} />
  {:else}
    <ul>
      {#each lists as l (l.id)}
        <li>
          <div>
            <strong data-user>{l.name}</strong>
            <span>{l.kind === 'pick' ? t('m.decider.kindPick', 'Pick') : t('m.decider.kindRotation', 'Rotation')}</span>
            <span data-user>{l.items.join(', ')}</span>
            {#if l.kind === 'rotation'}
              <span>{t('m.decider.had', 'Had a turn: {names}', { names: l.used.length > 0 ? l.used.join(', ') : '-' })}</span>
            {/if}
          </div>
          {#if canEdit}
            <div class="row" data-edit>
              <Button size="sm" onclick={() => void act(`/lists/${l.id}/pick`)}>
                {l.kind === 'pick' ? t('m.decider.pick', 'Pick one') : t('m.decider.next', 'Next turn')}
              </Button>
              <Button size="sm" variant="ghost" onclick={() => startEdit(l)}>{t('m.decider.edit', 'Edit')}</Button>
              <ConfirmButton label={t('m.decider.delete', 'Delete')} size="sm" onconfirm={() => void remove(l.id)} />
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if canEdit}
    <form
      class="editor"
      data-edit
      onsubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h3>{editingId ? t('m.decider.editList', 'Edit list') : t('m.decider.newList', 'New list')}</h3>
      <label>
        {t('m.decider.kind', 'Type')}
        <select bind:value={kind} disabled={editingId !== null}>
          <option value="pick">{t('m.decider.kindPick', 'Pick')}</option>
          <option value="rotation">{t('m.decider.kindRotation', 'Rotation')}</option>
        </select>
      </label>
      <label>{t('m.decider.name', 'Name')} <input bind:value={name} maxlength="60" required /></label>
      <label>
        {t('m.decider.items', 'Options, one per line')}
        <textarea bind:value={itemsText} rows="4" required></textarea>
      </label>
      <div class="row">
        <Button type="submit">{t('m.decider.save', 'Save list')}</Button>
        {#if editingId}<Button variant="ghost" onclick={resetForm}>{t('m.decider.cancel', 'Cancel')}</Button>{/if}
      </div>
    </form>
  {/if}
  {#if failed}<InlineError message={t('m.decider.failed', 'Could not decide. Try again.')} />{/if}

  <h3>{t('m.decider.history', 'Last results')}</h3>
  {#if history.length === 0}
    <Empty text={t('m.decider.none', 'Nothing decided yet')} />
  {:else}
    <ol>
      {#each history as r (r.id)}
        <li><ResultView result={r} {t} {locale} {timeZone} compact /></li>
      {/each}
    </ol>
  {/if}
  <Button onclick={() => close()}>{t('m.decider.close', 'Close')}</Button>
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 0.6em;
  }
  h2,
  h3 {
    margin: 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4em;
    align-items: center;
  }
  .tools,
  .editor,
  li > div:first-child {
    display: flex;
    flex-direction: column;
    gap: 0.4em;
  }
  .editor label {
    display: flex;
    flex-direction: column;
    gap: 0.2em;
  }
  ul,
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.5em;
  }
  input,
  select,
  textarea {
    min-height: 2.25em;
  }
  @media (pointer: coarse) {
    input,
    select,
    textarea {
      min-height: 44px;
    }
  }
</style>
