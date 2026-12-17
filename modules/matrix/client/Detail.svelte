<script lang="ts">
  // Matrix detail: four quadrants with every item. Edit level adds add, edit, move, complete, send to todo and delete.
  // A private matrix is only readable by its owner; anyone else sees a notice and no route is called.
  import { onMount, untrack } from 'svelte';
  import { DashError, type DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import { QUADRANTS, type ItemList, type Quadrant, type Settings, type Snapshot, type WireItem } from '../manifest.js';
  import { newer, openIn } from './model.js';

  let { data: pushed, level, isOwner, api, t, close }: DetailProps<Snapshot, Settings> = $props();

  const LABEL: Record<Quadrant, string> = $derived({
    do: t('m.matrix.q.do', 'Do now'),
    schedule: t('m.matrix.q.schedule', 'Schedule'),
    delegate: t('m.matrix.q.delegate', 'Delegate'),
    drop: t('m.matrix.q.drop', 'Drop'),
  });
  const HINT: Record<Quadrant, string> = $derived({
    do: t('m.matrix.h.do', 'Urgent and important'),
    schedule: t('m.matrix.h.schedule', 'Important, not urgent'),
    delegate: t('m.matrix.h.delegate', 'Urgent, not important'),
    drop: t('m.matrix.h.drop', 'Neither'),
  });

  const blocked = $derived(!!pushed?.hidden && !isOwner);
  const canEdit = $derived(level === 'edit' && isOwner && !blocked);

  let held = $state.raw<ItemList | null>(null);
  let loaded = $state(false);
  let error = $state('');
  let busy = $state(false);

  let title = $state('');
  let note = $state('');
  let quadrant = $state<Quadrant>('do');
  let editingId = $state<string | null>(null);
  let draftTitle = $state('');
  let draftNote = $state('');

  const load = async (): Promise<void> => {
    try {
      held = newer(held, await api.get<ItemList>('/items'));
      error = '';
    } catch {
      error = t('m.matrix.loadFailed', 'Could not load the matrix.');
    } finally {
      loaded = true;
    }
  };
  onMount(() => {
    if (!untrack(() => blocked)) void load();
  });
  // Someone else changed the matrix: a newer pushed revision triggers one reload.
  $effect(() => {
    const snap = pushed;
    if (!snap || blocked || !loaded) return;
    untrack(() => {
      if (!held || snap.epoch !== held.epoch || snap.rev > held.rev) void load();
    });
  });

  const change = serial(async (call: () => Promise<ItemList>): Promise<boolean> => {
    busy = true;
    error = '';
    try {
      held = newer(held, await call());
      return true;
    } catch (err) {
      const full = err instanceof DashError && err.code === 'invalid' && JSON.stringify(err.details ?? '').includes('full');
      error = full ? t('m.matrix.full', 'The matrix is full (200 open items). Complete or delete some first.') : t('m.matrix.failed', 'Could not save.');
      await load();
      return false;
    } finally {
      busy = false;
    }
  });

  const add = async (): Promise<void> => {
    const ok = await change(() => api.post<ItemList>('/items', { title, note, quadrant }));
    if (ok) {
      title = '';
      note = '';
    }
  };
  const patch = (item: WireItem, body: Record<string, unknown>): Promise<boolean> =>
    change(() => api.patch<ItemList>(`/items/${item.id}`, body));
  const remove = (item: WireItem): Promise<boolean> => change(() => api.delete<ItemList>(`/items/${item.id}`));
  const toTodo = (item: WireItem): Promise<boolean> => change(() => api.post<ItemList>(`/items/${item.id}/todo`, {}));
  const startEdit = (item: WireItem): void => {
    editingId = item.id;
    draftTitle = item.title;
    draftNote = item.note;
  };
  const saveEdit = async (item: WireItem): Promise<void> => {
    if (await patch(item, { title: draftTitle, note: draftNote })) editingId = null;
  };

  const items = $derived(held?.items ?? []);
  const doneItems = $derived(items.filter((i) => i.done));
</script>

<section class="detail">
  <h2>{t('m.matrix.detail', 'Eisenhower matrix')}</h2>
  {#if blocked}
    <Empty text={t('m.matrix.private', 'Private matrix.')} />
  {:else}
    {#if error}<InlineError message={error} onretry={() => void load()} />{/if}
    {#if canEdit}
      <form
        data-edit
        class="add"
        onsubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label>{t('m.matrix.titleLabel', 'Title')}<input bind:value={title} maxlength="120" required /></label>
        <label>{t('m.matrix.noteLabel', 'Note')}<input bind:value={note} maxlength="1000" /></label>
        <label>
          {t('m.matrix.quadrant', 'Quadrant')}
          <select bind:value={quadrant}>
            {#each QUADRANTS as q (q)}<option value={q}>{LABEL[q]}</option>{/each}
          </select>
        </label>
        <Button type="submit" {busy}>{t('m.matrix.add', 'Add')}</Button>
      </form>
    {/if}
    {#if !loaded}
      <p class="muted">{t('m.matrix.loading', 'Loading')}</p>
    {:else}
      <div class="grid">
        {#each QUADRANTS as q (q)}
          {@const open = openIn(items, q)}
          <section class="quad" data-quadrant={q} aria-label={LABEL[q]}>
            <h3>{LABEL[q]} <span class="count" data-value>{open.length}</span></h3>
            <p class="muted hint">{HINT[q]}</p>
            {#if open.length === 0}
              <p class="muted">{t('m.matrix.none', 'Nothing')}</p>
            {:else}
              <ul>
                {#each open as item (item.id)}
                  <li>
                    {#if editingId === item.id}
                      <form
                        data-edit
                        onsubmit={(e) => {
                          e.preventDefault();
                          void saveEdit(item);
                        }}
                      >
                        <label>{t('m.matrix.titleLabel', 'Title')}<input bind:value={draftTitle} maxlength="120" required /></label>
                        <label>{t('m.matrix.noteLabel', 'Note')}<input bind:value={draftNote} maxlength="1000" /></label>
                        <Button type="submit" {busy}>{t('m.matrix.save', 'Save')}</Button>
                        <Button variant="ghost" onclick={() => (editingId = null)}>{t('m.matrix.cancel', 'Cancel')}</Button>
                      </form>
                    {:else}
                      <span class="title" data-user>{item.title}</span>
                      {#if item.note}<span class="note muted" data-user>{item.note}</span>{/if}
                      {#if canEdit}
                        <span class="actions" data-edit>
                          <label>
                            <span class="sr">{t('m.matrix.moveTo', 'Move to')}</span>
                            <select
                              value={item.quadrant}
                              disabled={busy}
                              onchange={(e) => void patch(item, { quadrant: e.currentTarget.value })}
                            >
                              {#each QUADRANTS as target (target)}<option value={target}>{LABEL[target]}</option>{/each}
                            </select>
                          </label>
                          <Button size="sm" disabled={busy} onclick={() => void patch(item, { done: true })}>{t('m.matrix.complete', 'Done')}</Button>
                          <Button size="sm" variant="ghost" onclick={() => startEdit(item)}>{t('m.matrix.edit', 'Edit')}</Button>
                          <Button size="sm" variant="ghost" disabled={busy} onclick={() => void toTodo(item)}>{t('m.matrix.toTodo', 'Send to todo list')}</Button>
                          <ConfirmButton
                            label={t('m.matrix.delete', 'Delete')}
                            confirmLabel={t('m.matrix.deleteSure', 'Delete item?')}
                            size="sm"
                            disabled={busy}
                            onconfirm={() => void remove(item)}
                          />
                        </span>
                      {/if}
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
        {/each}
      </div>
      {#if doneItems.length > 0}
        <details class="done">
          <summary>{t('m.matrix.completed', 'Completed')} <span data-value>{doneItems.length}</span></summary>
          <ul>
            {#each doneItems as item (item.id)}
              <li>
                <s class="title" data-user>{item.title}</s>
                {#if canEdit}
                  <span class="actions" data-edit>
                    <Button size="sm" variant="ghost" disabled={busy} onclick={() => void patch(item, { done: false })}>{t('m.matrix.reopen', 'Reopen')}</Button>
                    <ConfirmButton
                      label={t('m.matrix.delete', 'Delete')}
                      confirmLabel={t('m.matrix.deleteSure', 'Delete item?')}
                      size="sm"
                      disabled={busy}
                      onconfirm={() => void remove(item)}
                    />
                  </span>
                {/if}
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    {/if}
  {/if}
  <Button variant="ghost" onclick={() => close()}>{t('m.matrix.close', 'Close')}</Button>
</section>

<style>
  .detail { color: var(--db-fg); min-width: 0; }
  h2, h3 { font-family: var(--db-font-heading); margin: 0 0 0.4em; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: var(--db-gap); margin: 0.8em 0; }
  .quad { background: var(--db-surface-2); border: 1px solid var(--db-border-color); border-radius: var(--db-radius); padding: 0.6em; min-width: 0; }
  .quad[data-quadrant='do'] { border-top: 3px solid var(--db-accent); }
  .quad[data-quadrant='schedule'] { border-top: 3px solid var(--db-ok); }
  .quad[data-quadrant='delegate'] { border-top: 3px solid var(--db-warn); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5em; }
  li { display: grid; gap: 0.2em; }
  .title { overflow-wrap: anywhere; }
  .note, .hint { font-size: 0.85em; margin: 0; }
  .muted { color: var(--db-muted); }
  .actions { display: flex; flex-wrap: wrap; gap: 0.3em; align-items: center; }
  .add { display: flex; flex-wrap: wrap; gap: 0.6em; align-items: end; }
  label { display: grid; gap: 0.15em; font-size: 0.9em; }
  input, select { font: inherit; color: var(--db-fg); background: var(--db-surface); border: 1px solid var(--db-border-color); border-radius: var(--db-radius); padding: 0.3em 0.4em; min-height: 2em; }
  input:focus-visible, select:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  @media (pointer: coarse) {
    input, select { min-height: 44px; }
  }
</style>
