<script lang="ts">
  import { untrack } from 'svelte';
  // Add / edit one time entry. Times are wall times in the user's zone (the server converts).
  import { Button } from '@dash/ui';
  import type { Translate } from '@dash/contract';
  import type { Project } from '../manifest.js';

  export interface Values {
    projectId: string;
    start: string;
    end: string;
    note: string;
  }
  let {
    projects,
    initial,
    open = false,
    busy,
    t,
    onsubmit,
    oncancel,
  }: {
    projects: Project[];
    initial?: Values;
    /** A running entry: it has no end yet, so the end input is hidden. */
    open?: boolean;
    busy: boolean;
    t: Translate;
    onsubmit: (v: Values) => void;
    oncancel?: () => void;
  } = $props();

  let projectId = $state(untrack(() => initial?.projectId ?? projects[0]?.id ?? ''));
  let start = $state(untrack(() => initial?.start ?? ''));
  let end = $state(untrack(() => initial?.end ?? ''));
  let note = $state(untrack(() => initial?.note ?? ''));
  // An entry of an archived project keeps it selectable.
</script>

<form
  class="entry-form"
  onsubmit={(e) => {
    e.preventDefault();
    onsubmit({ projectId, start, end, note });
  }}
>
  <label>
    {t('m.timetrack.project', 'Project')}
    <select bind:value={projectId} required>
      {#each projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
    </select>
  </label>
  <label>{t('m.timetrack.from', 'From')} <input type="datetime-local" bind:value={start} required /></label>
  {#if !open}<label>{t('m.timetrack.to', 'To')} <input type="datetime-local" bind:value={end} required /></label>{/if}
  <label>{t('m.timetrack.note', 'Note')} <input type="text" bind:value={note} maxlength="120" /></label>
  <div class="row">
    <Button type="submit" variant="primary" {busy}>{t('m.timetrack.save', 'Save')}</Button>
    {#if oncancel}<Button type="button" onclick={() => oncancel()}>{t('m.timetrack.cancel', 'Cancel')}</Button>{/if}
  </div>
</form>

<style>
  .entry-form {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    align-items: end;
  }
  label {
    display: grid;
    gap: 0.2rem;
    font-size: 0.85rem;
    color: var(--db-muted);
  }
  input,
  select {
    font: inherit;
    min-height: 2.25rem;
    color: var(--db-fg);
    background: var(--db-surface);
    border: 1px solid var(--db-border-color);
    border-radius: var(--db-radius);
    padding: 0 0.4rem;
  }
  .row {
    display: flex;
    gap: 0.5rem;
  }
  @media (pointer: coarse) {
    input,
    select {
      min-height: 44px;
    }
  }
</style>
