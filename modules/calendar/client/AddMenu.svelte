<script lang="ts">
  // "Add" for one day: an event (the editor), a todo (quick form, posted to the todo module) or a planned meal (the
  // recipes plan page, reached by a plain link).
  import type { Translate } from '@dash/contract';
  import { Button } from '@dash/ui';

  let {
    date,
    canEvent,
    t,
    onevent,
    ontodo,
  }: {
    date: string;
    /** Whether the user has a calendar to add an event to. */
    canEvent: boolean;
    t: Translate;
    onevent: () => void;
    ontodo: (title: string) => Promise<void>;
  } = $props();

  let open = $state(false);
  let todo = $state(false);
  let title = $state('');
  let busy = $state(false);

  function close(): void {
    open = false;
    todo = false;
    title = '';
  }
  async function submit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const text = title.trim();
    if (!text || busy) return;
    busy = true;
    try {
      await ontodo(text);
      close();
    } finally {
      busy = false;
    }
  }
</script>

<div class="add" data-testid="add-menu" data-edit>
  <Button aria-haspopup="menu" aria-expanded={open} onclick={() => (open ? close() : (open = true))}>{t('m.calendar.add', 'Add')}</Button>
  {#if open && !todo}
    <div class="menu" role="group" aria-label={t('m.calendar.addTo', 'Add to this day')}>
      {#if canEvent}<button type="button" data-testid="add-event" onclick={() => (close(), onevent())}>{t('m.calendar.add.event', 'Event')}</button>{/if}
      <button type="button" data-testid="add-todo" onclick={() => (todo = true)}>{t('m.calendar.add.todo', 'Todo')}</button>
      <a data-testid="add-meal" href={`?p=recipes&pp.view=plan&pp.plan=new&pp.date=${date}`}>{t('m.calendar.add.meal', 'Meal')}</a>
    </div>
  {/if}
  {#if open && todo}
    <form class="menu" data-testid="todo-form" onsubmit={submit}>
      <label>
        <span class="sr">{t('m.calendar.add.todoTitle', 'Todo')}</span>
        <input data-testid="todo-title" bind:value={title} maxlength="200" placeholder={t('m.calendar.add.todoPlaceholder', 'What needs doing?')} />
      </label>
      <Button type="submit" disabled={busy}>{t('m.calendar.add.save', 'Add')}</Button>
      <Button type="button" onclick={close}>{t('m.calendar.cancel', 'Cancel')}</Button>
    </form>
  {/if}
</div>

<style>
  .add { position: relative; display: inline-block; }
  .menu { position: absolute; inset-inline-end: 0; z-index: 5; display: grid; gap: 0.25rem; min-width: 10rem; margin-top: 0.25rem; padding: 0.4rem; background: var(--db-surface); border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); }
  .menu button, .menu a { font: inherit; text-align: start; color: inherit; text-decoration: none; padding: 0.35rem 0.5rem; background: none; border: 0; border-radius: var(--db-radius, 6px); cursor: pointer; }
  .menu button:hover, .menu a:hover { background: var(--db-surface-2, rgba(127, 127, 127, 0.15)); }
  .menu button:focus-visible, .menu a:focus-visible, input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  input { font: inherit; width: 100%; box-sizing: border-box; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  @media (pointer: coarse), (max-width: 600px) { .menu button, .menu a { min-height: 44px; display: flex; align-items: center; } }
</style>
