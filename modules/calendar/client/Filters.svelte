<script lang="ts">
  // What the page shows: kinds (events, todos, meals) and people. No param = everybody; `none` = nobody.
  import type { Translate } from '@dash/contract';
  import { UserChip } from '@dash/ui';

  const KINDS: Array<[string, string, string]> = [
    ['event', 'm.calendar.kind.event', 'Events'],
    ['todo', 'm.calendar.kind.todo', 'Todos'],
    ['meal', 'm.calendar.kind.meal', 'Meals'],
  ];

  let {
    kinds,
    selectedUsers,
    users,
    t,
    onchange,
  }: {
    /** Kinds that are shown. */
    kinds: string[];
    /** People whose items are shown; empty = everybody, `none` = nobody. */
    selectedUsers: string[];
    users: ReadonlyArray<{ id: string; name: string }>;
    t: Translate;
    /** The new filter, as page params (`kinds` / `users`, empty string = no filter). */
    onchange: (next: { kinds: string; users: string }) => void;
  } = $props();

  const EXTERNAL = 'external';
  /** `users` param value for "nobody ticked" (it matches no person id, so every item is filtered out). */
  const NONE = 'none';
  const everyone = $derived([...users.map((u) => u.id), EXTERNAL]);
  const userOn = (id: string): boolean => selectedUsers.length === 0 || selectedUsers.includes(id);
  function toggleKind(k: string): void {
    const next = KINDS.map(([id]) => id).filter((id) => (id === k ? !kinds.includes(id) : kinds.includes(id)));
    onchange({ kinds: next.length === KINDS.length ? '' : next.join(','), users: selectedUsers.join(',') });
  }
  function toggleUser(id: string): void {
    const next = everyone.filter((x) => (x === id ? !userOn(x) : userOn(x)));
    onchange({ kinds: kinds.length === KINDS.length ? '' : kinds.join(','), users: next.length === everyone.length ? '' : next.length === 0 ? NONE : next.join(',') });
  }
</script>

<div class="filters" data-testid="filters">
  <fieldset>
    <legend>{t('m.calendar.filter.kinds', 'Show')}</legend>
    {#each KINDS as [id, key, label] (id)}
      <label><input type="checkbox" data-kind={id} checked={kinds.includes(id)} onchange={() => toggleKind(id)} />{t(key, label)}</label>
    {/each}
  </fieldset>
  {#if users.length > 1}
    <fieldset>
      <legend>{t('m.calendar.filter.users', 'People')}</legend>
      {#each users as u (u.id)}
        <label><input type="checkbox" data-user-id={u.id} checked={userOn(u.id)} onchange={() => toggleUser(u.id)} /><UserChip id={u.id} name={u.name} size="sm" /></label>
      {/each}
      <label><input type="checkbox" data-user-id={EXTERNAL} checked={userOn(EXTERNAL)} onchange={() => toggleUser(EXTERNAL)} />{t('m.calendar.filter.external', 'External')}</label>
    </fieldset>
  {/if}
</div>

<style>
  .filters { display: flex; flex-wrap: wrap; gap: 0.75rem; }
  fieldset { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; border: 0; margin: 0; padding: 0; }
  legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  label { display: inline-flex; align-items: center; gap: 0.3rem; min-height: 1.5rem; }
  input:focus-visible { outline: 2px solid var(--db-focus, #1d4ed8); outline-offset: 2px; }
  @media (pointer: coarse), (max-width: 600px) { label { min-height: 44px; } }
</style>
