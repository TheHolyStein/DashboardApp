<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button, ChecklistRow, ConfirmButton, Empty, Field, InlineError, formatDateTime } from '@dash/ui';
  import type { Snapshot, TemplateItem } from '../server/types.js';
  import { moveBy, progress } from '../server/logic.js';
  import { MAX_RUNS, MAX_TEMPLATES } from '../server/types.js';
  import { exampleTemplates } from './examples.js';

  let { data, level, isOwner, t, api, locale, timeZone, close }: DetailProps<Snapshot> = $props();

  const EMPTY: Snapshot = { templates: [], runs: [], history: [] };
  let local = $state<Snapshot | null>(null);
  // A pushed snapshot replaces the optimistic copy returned by our own calls.
  $effect(() => {
    void data;
    local = null;
  });
  const snap = $derived(local ?? data ?? EMPTY);
  const canEdit = $derived(level === 'edit' && isOwner);

  interface Draft {
    id: string | null;
    name: string;
    items: { id?: string; label: string; section: boolean }[];
  }
  let draft = $state<Draft | null>(null);
  let newLabel = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);
  const nf = $derived(new Intl.NumberFormat(locale));

  async function call(fn: () => Promise<unknown>): Promise<boolean> {
    error = null;
    busy = true;
    try {
      const res = await fn();
      if (res) local = res as Snapshot;
      return true;
    } catch {
      error = t('m.checklists.failed', 'Could not save.');
      return false;
    } finally {
      busy = false;
    }
  }

  const startRun = (id: string) => call(() => api.post(`/templates/${id}/start`));
  const tick = (runId: string, itemId: string, done: boolean) => call(() => api.post(`/runs/${runId}/tick`, { itemId, done }));
  const reset = (runId: string) => call(() => api.post(`/runs/${runId}/reset`));
  const finish = (runId: string) => call(() => api.post(`/runs/${runId}/finish`));
  const abandon = (runId: string) => call(async () => { await api.delete(`/runs/${runId}`); return null; });
  const removeTemplate = (id: string) => call(async () => { await api.delete(`/templates/${id}`); return null; });
  const moveTemplate = (id: string, dir: 'up' | 'down') => call(() => api.post(`/templates/${id}/move`, { dir }));

  function edit(id: string | null): void {
    const tpl = snap.templates.find((x) => x.id === id);
    draft = tpl
      ? { id: tpl.id, name: tpl.name, items: tpl.items.map((i: TemplateItem) => ({ ...i })) }
      : { id: null, name: '', items: [] };
    newLabel = '';
  }
  function addItem(section: boolean): void {
    const label = newLabel.trim();
    if (!draft || !label) return;
    draft.items.push({ label, section });
    newLabel = '';
  }
  async function save(): Promise<void> {
    if (!draft) return;
    const body = { name: draft.name, items: draft.items };
    const ok = await call(() => (draft?.id ? api.put(`/templates/${draft.id}`, body) : api.post('/templates', body)));
    if (ok) draft = null;
  }
  async function addExamples(): Promise<void> {
    for (const ex of exampleTemplates(t)) {
      if (!(await call(() => api.post('/templates', ex)))) return;
    }
  }

  const duration = (sec: number): string => {
    const m = Math.floor(sec / 60);
    return m >= 60 ? `${nf.format(Math.floor(m / 60))} h ${nf.format(m % 60)} min` : `${nf.format(m)} min ${nf.format(sec % 60)} s`;
  };
  const when = (iso: string): string => formatDateTime(iso, { timeZone, locale, style: 'datetime' });
</script>

<section>
  <h2>{t('m.checklists.title', 'Checklists')}</h2>
  {#if error}<InlineError message={error} />{/if}

  <h3>{t('m.checklists.runs', 'Running')}</h3>
  {#if snap.runs.length === 0}
    <Empty text={t('m.checklists.noRun', 'No checklist running.')} />
  {/if}
  {#each snap.runs as run (run.id)}
    {@const p = progress(run.items)}
    <article class="run">
      <header>
        <strong data-user>{run.name}</strong>
        <span data-value>{nf.format(p.done)}/{nf.format(p.total)}</span>
      </header>
      <p class="muted">{t('m.checklists.startedBy', 'Started by')} <span data-user>{run.startedBy}</span>, <span data-value>{when(run.startedAt)}</span></p>
      {#each run.items as item (item.id)}
        {#if item.section}
          <h4 data-user>{item.label}</h4>
        {:else}
          <ChecklistRow checked={item.doneAt !== null} label={item.label} disabled={!canEdit || busy} ontoggle={() => void tick(run.id, item.id, item.doneAt === null)}>
            {#if item.doneBy && item.doneAt}
              <span class="muted"><span data-user>{item.doneBy}</span> <span data-value>{when(item.doneAt)}</span></span>
            {/if}
          </ChecklistRow>
        {/if}
      {/each}
      {#if canEdit}
        <div class="actions" data-edit>
          <Button onclick={() => void finish(run.id)} disabled={busy}>{t('m.checklists.finish', 'Finish')}</Button>
          <ConfirmButton variant="ghost" label={t('m.checklists.reset', 'Reset')} confirmLabel={t('m.checklists.resetSure', 'Untick all?')} onconfirm={() => void reset(run.id)} />
          <ConfirmButton label={t('m.checklists.abandon', 'Abandon')} confirmLabel={t('m.checklists.abandonSure', 'Really abandon?')} onconfirm={() => void abandon(run.id)} />
        </div>
      {/if}
    </article>
  {/each}

  <h3>{t('m.checklists.templates', 'Templates')}</h3>
  {#if snap.templates.length === 0 && !draft}
    <Empty text={t('m.checklists.noTemplates', 'No templates yet. Open to create one.')} />
    {#if canEdit}
      <div data-edit>
        <p class="muted">{t('m.checklists.examplesHint', 'Start with examples: weekend trip packing, leaving the house, weekly cleaning.')}</p>
        <Button onclick={() => void addExamples()} disabled={busy}>{t('m.checklists.addExamples', 'Add example templates')}</Button>
      </div>
    {/if}
  {/if}
  <ul class="templates">
    {#each snap.templates as tpl, i (tpl.id)}
      <li>
        <span class="tname" data-user>{tpl.name}</span>
        {#if canEdit}
          <span class="actions" data-edit>
            <Button size="sm" onclick={() => void startRun(tpl.id)} disabled={busy || snap.runs.length >= MAX_RUNS}>{t('m.checklists.start', 'Start')}</Button>
            <Button size="sm" variant="ghost" onclick={() => edit(tpl.id)}>{t('m.checklists.editTemplate', 'Edit')}</Button>
            <Button size="sm" variant="ghost" disabled={i === 0 || busy} aria-label={t('m.checklists.up', 'Move up')} onclick={() => void moveTemplate(tpl.id, 'up')}>↑</Button>
            <Button size="sm" variant="ghost" disabled={i === snap.templates.length - 1 || busy} aria-label={t('m.checklists.down', 'Move down')} onclick={() => void moveTemplate(tpl.id, 'down')}>↓</Button>
            <ConfirmButton size="sm" label={t('m.checklists.delete', 'Delete')} onconfirm={() => void removeTemplate(tpl.id)} />
          </span>
        {/if}
      </li>
    {/each}
  </ul>
  {#if canEdit && snap.runs.length >= MAX_RUNS}
    <p class="muted" data-edit>{t('m.checklists.runLimit', 'Too many checklists are running. Finish or abandon one first.')}</p>
  {/if}
  {#if canEdit && !draft}
    <div data-edit>
      {#if snap.templates.length >= MAX_TEMPLATES}
        <p class="muted">{t('m.checklists.templateLimit', 'Template limit reached. Delete one to add another.')}</p>
      {:else}
        <Button onclick={() => edit(null)}>{t('m.checklists.newTemplate', 'New template')}</Button>
      {/if}
    </div>
  {/if}

  {#if canEdit && draft}
    <form
      class="editor"
      data-edit
      onsubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field label={t('m.checklists.name', 'Name')}>
        {#snippet children({ describedBy })}
          <input bind:value={draft!.name} maxlength="80" required aria-describedby={describedBy} />
        {/snippet}
      </Field>
      <ol>
        {#each draft.items as item, i (i)}
          <li>
            <input bind:value={item.label} maxlength="120" required aria-label={t('m.checklists.itemLabel', 'Item')} class:section={item.section} />
            <label class="chk"><input type="checkbox" bind:checked={item.section} />{t('m.checklists.isSection', 'Header')}</label>
            <Button size="icon" variant="ghost" disabled={i === 0} aria-label={t('m.checklists.up', 'Move up')} onclick={() => draft && (draft.items = moveBy(draft.items, i, 'up'))}>↑</Button>
            <Button size="icon" variant="ghost" disabled={i === (draft?.items.length ?? 0) - 1} aria-label={t('m.checklists.down', 'Move down')} onclick={() => draft && (draft.items = moveBy(draft.items, i, 'down'))}>↓</Button>
            <Button size="icon" variant="ghost" aria-label={t('m.checklists.removeItem', 'Remove item')} onclick={() => draft?.items.splice(i, 1)}>✕</Button>
          </li>
        {/each}
      </ol>
      <div class="add">
        <input bind:value={newLabel} maxlength="120" aria-label={t('m.checklists.newItem', 'New item')} placeholder={t('m.checklists.newItem', 'New item')} />
        <Button onclick={() => addItem(false)}>{t('m.checklists.addItem', 'Add item')}</Button>
        <Button onclick={() => addItem(true)}>{t('m.checklists.addHeader', 'Add header')}</Button>
      </div>
      <div class="actions">
        <Button type="submit" busy={busy}>{t('m.checklists.save', 'Save')}</Button>
        <Button variant="ghost" onclick={() => (draft = null)}>{t('m.checklists.cancel', 'Cancel')}</Button>
      </div>
    </form>
  {/if}

  <h3>{t('m.checklists.history', 'History')}</h3>
  {#if snap.history.length === 0}
    <Empty text={t('m.checklists.noHistory', 'Nothing finished yet.')} />
  {:else}
    <ul class="history">
      {#each snap.history as h (h.id)}
        <li>
          <span data-user>{h.name}</span>
          <span class="muted" data-value>{when(h.finishedAt)} · {duration(h.durationSec)} · {nf.format(h.done)}/{nf.format(h.total)}</span>
        </li>
      {/each}
    </ul>
  {/if}

  <Button onclick={() => close()}>{t('m.checklists.close', 'Close')}</Button>
</section>

<style>
  section { display: grid; gap: 0.6rem; }
  h2, h3, h4, p { margin: 0; }
  ul, ol { list-style: none; margin: 0; padding: 0; }
  .muted { color: var(--db-muted, #4a5260); font-size: 0.9em; }
  .run { display: grid; gap: 0.2rem; padding: 0.5rem; border: 1px solid var(--db-border-color, currentColor); border-radius: var(--db-radius, 6px); }
  .run header { display: flex; justify-content: space-between; gap: 0.5rem; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.3rem; align-items: center; }
  .templates li, .history li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.3rem; min-height: 44px; }
  .editor { display: grid; gap: 0.5rem; }
  .editor ol li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; }
  .editor ol li > input:first-child { flex: 1; min-width: 8rem; min-height: 44px; }
  .section { font-weight: 700; }
  .chk { display: inline-flex; align-items: center; gap: 0.3rem; min-height: 44px; }
  .add { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .add input { flex: 1; min-width: 8rem; min-height: 44px; }
</style>
