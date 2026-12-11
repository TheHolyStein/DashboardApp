<script lang="ts">
  // A scroll of quests, one heading for each list, with wax seals as checkboxes. Same controls and rules as the module's
  // own tile: the owner sees their private items too, ticks them off and adds new ones.
  import { untrack } from 'svelte';
  import { DashError, type TileProps } from '@dash/contract';
  import { formatDate, newer, useNow } from '@dash/ui/theme-tiles';
  import { LISTS, splitAssignee, type ListId, type Quest, type QuestData, type QuestList, type QuestSettings } from './quests.js';

  let { data: pushed, settings, level, isOwner, size, stale, api, t, locale, timeZone }: TileProps<QuestData, QuestSettings> = $props();

  const MAX = 12;
  const ticker = useNow(() => false);

  // A snapshot older than the one on screen (a late or reordered push) is ignored.
  let snap = $state.raw(untrack(() => pushed));
  let held = $state.raw<QuestList | null>(null);
  let names = $state.raw<Record<string, string>>({});
  let loadFailed = $state(false);

  async function load(): Promise<void> {
    try {
      held = newer(held, await api.get<QuestList>('/items'));
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }
  $effect.pre(() => {
    const next = pushed;
    if (next) untrack(() => (snap = newer(snap, next)));
  });
  // Every push means that something changed: the owner's own list is fetched again.
  $effect(() => {
    void snap;
    if (isOwner) untrack(() => void load());
  });
  $effect(() => {
    if (!isOwner) return;
    untrack(() => api.get<Array<{ id: string; name: string }>>('/users')).then((users) => (names = Object.fromEntries(users.map((u) => [u.id, u.name]))), () => undefined);
  });

  const items = $derived.by((): Quest[] | undefined => {
    if (!isOwner || !held) return snap?.items;
    const me = held.userId;
    return held.items
      .filter((i) => settings.lists.includes(i.list) && (settings.show === 'all' || i.assigneeId === null || i.assigneeId === me) && !(settings.hideDone && i.done))
      .slice(0, MAX)
      .map((i) => ({ ...i, assigneeName: i.assigneeId === null ? null : (names[i.assigneeId] ?? null) }));
  });
  const roomy = $derived(size.h >= 3);
  const groups = $derived(
    roomy
      ? LISTS.map((list) => ({ list, items: (items ?? []).filter((i) => i.list === list) })).filter((g) => g.items.length > 0)
      : [{ list: null, items: (items ?? []).slice(0, 3) }],
  );
  const canEdit = $derived(level === 'edit' && isOwner && (snap?.canEdit ?? true));
  const listLabel = (l: ListId): string =>
    ({
      day: () => t('m.todo.list.day', 'Day'),
      week: () => t('m.todo.list.week', 'Week'),
      month: () => t('m.todo.list.month', 'Month'),
      deadline: () => t('m.todo.list.deadline', 'Deadline'),
      shopping: () => t('m.todo.list.shopping', 'Shopping'),
      chores: () => t('m.todo.list.chores', 'Chores'),
    })[l]();

  let error = $state('');
  let hint = $state('');
  /** Ticks on their way to the server: the seal shows the new state at once. */
  let pending = $state<Record<string, boolean>>({});

  async function toggle(item: Quest, box: HTMLInputElement): Promise<void> {
    const waiting = pending[item.id];
    if (waiting !== undefined) {
      box.checked = waiting;
      return;
    }
    error = '';
    hint = '';
    pending[item.id] = !item.done;
    try {
      held = newer(held, await api.post<QuestList>(`/items/${item.id}/done`, { version: item.version, done: !item.done }));
    } catch (err) {
      if (err instanceof DashError && (err.code === 'conflict' || err.code === 'not_found')) {
        hint = t('m.todo.conflict', 'Someone else changed this item. It has been refreshed.');
        void load();
      } else error = t('m.todo.saveFailed', 'Could not save your change.');
    } finally {
      delete pending[item.id];
    }
  }

  let text = $state('');
  let adding = $state(false);
  async function quickAdd(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const { title, handle } = splitAssignee(text);
    if (adding || title === '') return;
    adding = true;
    error = '';
    try {
      held = newer(held, await api.post<QuestList>('/items', { list: settings.lists[0] ?? 'week', title, ...(handle ? { assigneeHandle: handle } : {}) }));
      text = '';
    } catch {
      error = t('m.todo.addFailed', 'Could not add the item. Check the @name.');
    } finally {
      adding = false;
    }
  }
</script>

<div class="scroll" class:stale>
  <div class="sheet">
    {#if !items}
      <p class="muted">{t('m.todo.loading', 'Loading…')}</p>
    {:else if items.length === 0}
      <p class="muted">{t('m.todo.empty', 'Nothing to do.')}</p>
    {:else}
      {#each groups as g (g.list)}
        {#if g.list}<h3>{listLabel(g.list)}</h3>{/if}
        <ul>
          {#each g.items as item (item.id)}
            {@const done = pending[item.id] ?? item.done}
            <li class:done class:late={!done && item.due !== null && Date.parse(item.due) < ticker.now.getTime()}>
              {#if canEdit}
                <input
                  type="checkbox" data-edit checked={done} onchange={(e) => toggle(item, e.currentTarget)}
                  aria-label={done ? t('m.todo.reopen', 'Mark as open: {title}', { title: item.title }) : t('m.todo.complete', 'Mark as done: {title}', { title: item.title })}
                />
              {:else}<span class="mark" class:filled={done} aria-hidden="true"></span>{/if}
              <span class="what">
                <span class="title" data-user>{item.title}</span>
                {#if item.due}<span class="meta" data-value>{formatDate(item.due, locale, timeZone, { weekday: 'short', day: 'numeric', month: 'short' })}</span>{/if}
                {#if item.assigneeName}<span class="meta" data-user>{item.assigneeName}</span>{/if}
              </span>
            </li>
          {/each}
        </ul>
      {/each}
    {/if}
    {#if hint}<p class="muted" role="status">{hint}</p>{/if}
    {#if error}<p class="error" role="alert">{error}</p>{:else if loadFailed}<p class="error" role="alert">{t('m.todo.loadFailed', 'Could not load the list.')}</p>{/if}
  </div>
  {#if canEdit && roomy}
    <form onsubmit={quickAdd}>
      <input class="new" data-edit bind:value={text} maxlength="220" placeholder={t('m.todo.quickAdd', 'Add item, @name to assign')} aria-label={t('m.todo.quickAddLabel', 'Add an item')} />
      <button type="submit" data-edit aria-busy={adding}>{t('m.todo.add', 'Add')}</button>
    </form>
  {/if}
</div>

<style>
  .scroll { display: flex; flex-direction: column; gap: 0.4rem; width: 100%; height: 100%; }
  .stale { opacity: 0.8; }
  .sheet { flex: 1; min-height: 0; overflow: auto; }
  h3 { margin: 0.35rem 0 0.1rem; font-family: var(--db-font-heading); font-size: 1rem; font-weight: 400; line-height: 1.2; color: var(--db-accent); }
  h3:first-child { margin-top: 0; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: flex-start; gap: 0.5rem; padding: 0.15rem 0; line-height: 1.35; }
  /* An empty ring of wax; ticked, the seal is pressed. */
  input[type='checkbox'], .mark { flex: none; box-sizing: border-box; width: 1.35rem; height: 1.35rem; margin: 0; appearance: none; border: 2px solid var(--db-border-color); border-radius: 50% 46% 52% 48%; background: var(--db-surface-2); }
  input[type='checkbox'] { cursor: pointer; }
  input[type='checkbox']:checked, .filled { border-color: #5e1414; background: radial-gradient(circle, #f3e2ae 0 14%, #7b1e1e 18% 42%, #a33530 46% 54%, #7b1e1e 58%); }
  .what { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.5rem; min-width: 0; }
  .title { overflow-wrap: anywhere; }
  .done .title { text-decoration: line-through; color: var(--db-muted); }
  .meta { font-size: 0.85rem; color: var(--db-muted); }
  .late .meta { color: var(--db-crit); }
  p { margin: 0; }
  .muted { color: var(--db-muted); }
  .error { padding-left: 0.5em; border-left: 3px solid var(--db-crit); }
  form { display: flex; gap: 0.4rem; }
  .new, button { font: inherit; padding: 0.3rem 0.6rem; color: var(--db-fg); background: var(--db-surface); border: var(--db-border); border-radius: var(--db-radius); }
  .new { flex: 1; min-width: 0; }
  .new::placeholder { color: var(--db-muted); opacity: 1; }
  button { cursor: pointer; }
</style>
