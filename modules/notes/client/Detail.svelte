<script lang="ts">
  // Notes detail: the board's full notes. The owner loads them from the caller-scoped route and edits them (add, edit,
  // pin, delete); each change carries the note's version, and a 409 refreshes the list and keeps the typed text. On a
  // shared page (`isOwner` false) only the pushed snapshot is shown, read-only: no route is called.
  import { onMount, untrack } from 'svelte';
  import { DashError, type DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, formatDateTime, serial } from '@dash/ui';
  import { NOTE_COLORS, type NoteColor, type NoteList, type Settings, type Snapshot, type WireNote } from '../manifest.js';
  import NoteCard from './NoteCard.svelte';
  import { newer } from './model.js';

  let { data: pushed, level, isOwner, api, t, locale, timeZone }: DetailProps<Snapshot, Settings> = $props();

  const COLOR_LABEL: Record<NoteColor, string> = { default: 'Plain', accent: 'Accent', ok: 'Green', warn: 'Amber' };
  const canEdit = $derived(level === 'edit' && isOwner);
  const stamp = (iso: string): string => formatDateTime(iso, { locale, timeZone, style: 'datetime' });

  // The owner's one source of truth: only data at least as new as what is held replaces it.
  let held = $state.raw<NoteList | null>(null);
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state('');
  let hint = $state('');

  let text = $state('');
  let color = $state<NoteColor>('default');
  let editingId = $state<string | null>(null);
  let draft = $state('');

  const load = async (): Promise<void> => {
    try {
      held = newer(held, await api.get<NoteList>('/notes'));
      error = '';
    } catch {
      error = t('m.notes.loadFailed', 'Could not load the notes.');
    } finally {
      loaded = true;
    }
  };

  onMount(() => {
    if (isOwner) void load();
  });

  // A pushed snapshot newer than the list held means someone changed the board: reload once.
  $effect(() => {
    const snap = pushed;
    if (!snap || !isOwner || !loaded) return;
    untrack(() => {
      if (!held || snap.epoch !== held.epoch || snap.rev > held.rev) void load();
    });
  });

  /** One change at a time; each answer replaces the held list when it is newer. */
  let lastCall: (() => Promise<NoteList>) | null = null;
  const change = serial(async (call: () => Promise<NoteList>): Promise<boolean> => {
    lastCall = call;
    busy = true;
    error = '';
    hint = '';
    try {
      held = newer(held, await call());
      return true;
    } catch (err) {
      if (err instanceof DashError && err.code === 'conflict') {
        hint = t('m.notes.changed', 'Someone else changed this note. It has been refreshed.');
        await load();
      } else if (err instanceof DashError && err.code === 'not_found') {
        hint = t('m.notes.gone', 'This note was deleted by someone else.');
        await load();
      } else {
        error = t('m.notes.failed', 'Could not save.');
      }
      return false;
    } finally {
      busy = false;
    }
  });

  const retry = async (): Promise<void> => {
    if (lastCall) await change(lastCall);
  };

  const current = (id: string): WireNote | undefined => held?.notes.find((n) => n.id === id);

  async function add(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const body = { text: text.trim(), color };
    if (body.text === '') return;
    if (await change(() => api.post<NoteList>('/notes', body))) {
      text = '';
      color = 'default';
    }
  }

  async function togglePin(note: WireNote): Promise<void> {
    const cur = current(note.id);
    if (!cur) return;
    await change(() => api.patch<NoteList>(`/notes/${cur.id}`, { version: cur.version, pinned: !cur.pinned }));
  }

  async function saveEdit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const cur = editingId ? current(editingId) : undefined;
    const body = draft.trim();
    if (!cur || body === '') return;
    // The version is read from the held list at save time: after a conflict the user saves against the refreshed note.
    if (await change(() => api.patch<NoteList>(`/notes/${cur.id}`, { version: cur.version, text: body }))) editingId = null;
  }

  async function remove(note: WireNote): Promise<void> {
    const cur = current(note.id);
    if (!cur) return;
    await change(() => api.delete<NoteList>(`/notes/${cur.id}`, { version: cur.version }));
  }

  const startEdit = (note: WireNote): void => {
    editingId = note.id;
    draft = note.text;
  };
</script>

<section class="detail">
  <h2>{t('m.notes.title', 'Notes')}</h2>

  {#if !isOwner}
    {#if !pushed}
      <p class="muted">{t('m.notes.loading', 'Loading')}</p>
    {:else if pushed.hidden}
      <p class="muted">{t('m.notes.privateOther', 'This is a private board.')}</p>
    {:else if pushed.notes.length === 0}
      <Empty text={t('m.notes.empty', 'No notes yet.')} />
    {:else}
      <ul class="list">
        {#each pushed.notes as note (note.id)}
          <li>
            <NoteCard text={note.text} color={note.color} pinned={note.pinned} author={note.authorName} pinLabel={t('m.notes.pinned', 'Pinned')} />
          </li>
        {/each}
      </ul>
      {#if pushed.total > pushed.notes.length}
        <p class="muted"><span data-value>{pushed.total - pushed.notes.length}</span> {t('m.notes.more', 'more')}</p>
      {/if}
    {/if}
  {:else if !loaded}
    <p class="muted">{t('m.notes.loading', 'Loading')}</p>
  {:else if held}
    {#if canEdit}
      <form class="add" onsubmit={add}>
        <label>
          {t('m.notes.text', 'New note')}
          <textarea bind:value={text} maxlength="2000" rows="3" required data-edit></textarea>
        </label>
        <label>
          {t('m.notes.color', 'Colour')}
          <select bind:value={color} data-edit>
            {#each NOTE_COLORS as c (c)}
              <option value={c}>{t(`m.notes.color.${c}`, COLOR_LABEL[c])}</option>
            {/each}
          </select>
        </label>
        <Button type="submit" {busy} data-edit>{t('m.notes.add', 'Add note')}</Button>
      </form>
    {/if}

    {#if held.notes.length === 0}
      <Empty text={t('m.notes.empty', 'No notes yet.')} />
    {:else}
      <ul class="list">
        {#each held.notes as note (note.id)}
          <li class="entry">
            {#if canEdit && editingId === note.id}
              <form class="edit" onsubmit={saveEdit}>
                <label>
                  {t('m.notes.edit', 'Edit note')}
                  <textarea bind:value={draft} maxlength="2000" rows="3" required data-edit></textarea>
                </label>
                <Button type="submit" {busy} data-edit>{t('m.notes.save', 'Save')}</Button>
                <Button onclick={() => (editingId = null)}>{t('m.notes.cancel', 'Cancel')}</Button>
              </form>
            {:else}
              <NoteCard
                text={note.text}
                color={note.color}
                pinned={note.pinned}
                author={note.authorName}
                pinLabel={t('m.notes.pinned', 'Pinned')}
                time={stamp(note.updatedAt)}
              />
              {#if canEdit}
                <div class="actions">
                  <Button onclick={() => startEdit(note)} data-edit>{t('m.notes.edit', 'Edit')}</Button>
                  <Button onclick={() => togglePin(note)} {busy} data-edit>
                    {note.pinned ? t('m.notes.unpin', 'Unpin') : t('m.notes.pin', 'Pin')}
                  </Button>
                  <ConfirmButton label={t('m.notes.delete', 'Delete')} confirmLabel={t('m.notes.deleteSure', 'Delete note?')} onconfirm={() => remove(note)} disabled={busy} />
                </div>
              {/if}
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if error}<InlineError message={error} onretry={retry} />{/if}
  {#if hint}<p role="status">{hint}</p>{/if}
</section>

<style>
  .detail { color: var(--db-fg); }
  .list { list-style: none; margin: 0.6em 0 0; padding: 0; display: grid; gap: var(--db-gap); }
  .add, .edit { display: grid; gap: 0.5em; margin-bottom: 0.6em; }
  label { display: grid; gap: 0.2em; }
  textarea, select { font: inherit; color: var(--db-fg); background: var(--db-surface); border: 1px solid var(--db-border-color); border-radius: var(--db-radius); padding: 0.35em; }
  textarea:focus-visible, select:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  .actions { display: flex; gap: 0.4em; flex-wrap: wrap; margin-top: 0.3em; }
  .muted { color: var(--db-muted); }
</style>
