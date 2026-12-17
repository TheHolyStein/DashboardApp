<script lang="ts">
  // Preset picker and editor. Switching is offered only while the timer is idle (the server enforces it too).
  import { Button, ConfirmButton, Field, InlineError } from '@dash/ui';
  import type { ModuleApi, Translate } from '@dash/contract';
  import { presetFields, type Preset, type PresetFields, type PresetList } from '../manifest.js';

  let { list, idle, api, t, onlist }: { list: PresetList; idle: boolean; api: ModuleApi; t: Translate; onlist: (l: PresetList) => void } = $props();

  const BLANK: PresetFields = { name: '', workMin: 25, shortMin: 5, longMin: 15, longEvery: 4, autoBreak: false, autoWork: false, goal: 8 };

  /** null: closed; '' : a new preset; otherwise the id being edited. */
  let editing = $state<string | null>(null);
  let draft = $state<PresetFields>({ ...BLANK });
  let invalid = $state(false);
  let failed = $state(false);
  let busy = $state(false);

  function open(p: Preset | null): void {
    editing = p ? p.id : '';
    draft = p ? { name: p.name, workMin: p.workMin, shortMin: p.shortMin, longMin: p.longMin, longEvery: p.longEvery, autoBreak: p.autoBreak, autoWork: p.autoWork, goal: p.goal } : { ...BLANK };
    invalid = false;
  }

  async function run(fn: () => Promise<void>): Promise<void> {
    busy = true;
    failed = false;
    try {
      await fn();
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }

  const use = (id: string) => run(async () => onlist(await api.put<PresetList>('/presets/active', { id })));
  const remove = (id: string) =>
    run(async () => {
      await api.delete('/presets/' + id);
      onlist(await api.get<PresetList>('/presets'));
    });

  async function save(event: Event): Promise<void> {
    event.preventDefault();
    const parsed = presetFields.safeParse(draft);
    invalid = !parsed.success;
    if (!parsed.success) return;
    const id = editing;
    await run(async () => {
      onlist(id ? await api.patch<PresetList>('/presets/' + id, parsed.data) : await api.post<PresetList>('/presets', parsed.data));
      editing = null;
    });
  }

  const summary = (p: Preset): string =>
    t('m.pomodoro.summary', '{work}/{short}/{long} min, long break every {every}, goal {goal}', { work: p.workMin, short: p.shortMin, long: p.longMin, every: p.longEvery, goal: p.goal });
</script>

<div class="presets" data-edit>
  <h3>{t('m.pomodoro.presets', 'Presets')}</h3>
  <ul>
    {#each list.presets as p (p.id)}
      <li class:active={p.id === list.activeId}>
        <div class="what">
          <strong data-user>{p.name}</strong>
          <span class="muted" data-value>{summary(p)}</span>
        </div>
        <div class="acts">
          {#if p.id === list.activeId}
            <span class="badge">{t('m.pomodoro.active', 'Active')}</span>
          {:else}
            <Button size="sm" disabled={!idle || busy} onclick={() => void use(p.id)}>{t('m.pomodoro.use', 'Use')}</Button>
          {/if}
          <Button size="sm" disabled={busy} onclick={() => open(p)}>{t('m.pomodoro.edit', 'Edit')}</Button>
          {#if list.presets.length > 1 && (idle || p.id !== list.activeId)}
            <ConfirmButton size="sm" label={t('m.pomodoro.delete', 'Delete')} confirmLabel={t('m.pomodoro.deleteConfirm', 'Delete preset?')} disabled={busy} onconfirm={() => remove(p.id)} />
          {/if}
        </div>
      </li>
    {/each}
  </ul>
  {#if !idle}<p class="muted">{t('m.pomodoro.switchIdle', 'Presets can be switched while the timer is idle.')}</p>{/if}
  {#if editing === null}
    <Button disabled={list.presets.length >= 12} onclick={() => open(null)}>{t('m.pomodoro.newPreset', 'New preset')}</Button>
  {:else}
    <form onsubmit={save}>
      <Field label={t('m.pomodoro.name', 'Name')}>
        {#snippet children({ describedBy })}
          <input type="text" maxlength="40" required aria-describedby={describedBy} bind:value={draft.name} />
        {/snippet}
      </Field>
      <div class="grid">
        <Field label={t('m.pomodoro.workMin', 'Focus minutes')}>
          <input type="number" min="1" max="180" bind:value={draft.workMin} />
        </Field>
        <Field label={t('m.pomodoro.shortMin', 'Short break minutes')}>
          <input type="number" min="1" max="60" bind:value={draft.shortMin} />
        </Field>
        <Field label={t('m.pomodoro.longMin', 'Long break minutes')}>
          <input type="number" min="1" max="120" bind:value={draft.longMin} />
        </Field>
        <Field label={t('m.pomodoro.longEvery', 'Long break every N rounds')}>
          <input type="number" min="2" max="12" bind:value={draft.longEvery} />
        </Field>
        <Field label={t('m.pomodoro.goal', 'Daily goal (rounds)')}>
          <input type="number" min="1" max="30" bind:value={draft.goal} />
        </Field>
      </div>
      <label class="check"><input type="checkbox" bind:checked={draft.autoBreak} /> {t('m.pomodoro.autoBreak', 'Start breaks automatically')}</label>
      <label class="check"><input type="checkbox" bind:checked={draft.autoWork} /> {t('m.pomodoro.autoWork', 'Start focus rounds automatically')}</label>
      {#if invalid}<p role="alert" class="err">{t('m.pomodoro.invalid', 'Check the values: all fields are required and within range.')}</p>{/if}
      <div class="acts">
        <Button type="submit" variant="primary" {busy}>{t('m.pomodoro.save', 'Save')}</Button>
        <Button disabled={busy} onclick={() => (editing = null)}>{t('m.pomodoro.cancel', 'Cancel')}</Button>
      </div>
    </form>
  {/if}
  {#if failed}<InlineError message={t('m.pomodoro.failed', 'Could not save.')} />{/if}
</div>

<style>
  .presets {
    display: grid;
    gap: 0.5rem;
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
    font-weight: 600;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.6rem;
    border: var(--db-border, 1px solid #c9ced6);
    border-radius: var(--db-radius, 8px);
  }
  li.active {
    border-color: var(--db-accent);
  }
  .what {
    display: grid;
  }
  .muted {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
  .badge {
    font-size: 0.85rem;
    padding: 0.1rem 0.5rem;
    border: 1px solid var(--db-accent);
    border-radius: 999px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0 0.75rem;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: 1.75rem;
  }
  .err {
    color: var(--db-fg);
    border-left: 3px solid var(--db-crit);
    padding-left: 0.5em;
  }
  input[type='text'],
  input[type='number'] {
    font: inherit;
    padding: 0.4rem 0.5rem;
    width: 100%;
    box-sizing: border-box;
  }
  @media (pointer: coarse) {
    input,
    li :global(button) {
      min-height: 44px;
    }
  }
</style>
