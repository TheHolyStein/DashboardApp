<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, formatDateTime, serial } from '@dash/ui';
  import type { HistoryEntry, Snapshot, WirePlant } from '../manifest.js';
  import { statusOf } from './status.js';

  let { data, level, isOwner, t, api, close, locale, timeZone }: DetailProps<Snapshot> = $props();

  let failed = $state(false);
  let history = $state<{ id: string; entries: HistoryEntry[] } | null>(null);
  let editing = $state<string | null>(null); // plant id, or 'new'
  let form = $state<{ name: string; location: string; waterEvery: number | null; fertEvery: number | null; notes: string; lastWatered: string }>({ name: '', location: '', waterEvery: 7, fertEvery: 0, notes: '', lastWatered: '' });
  let formError = $state(false);

  const run = serial(async (fn: () => Promise<unknown>): Promise<void> => {
    failed = false;
    try {
      await fn();
    } catch {
      failed = true;
    }
  });

  const stamp = (iso: string) => formatDateTime(iso, { timeZone, locale, style: 'datetime' });

  function startEdit(p: WirePlant | null): void {
    editing = p ? p.id : 'new';
    form = p
      ? { name: p.name, location: p.location, waterEvery: p.waterEvery, fertEvery: p.fertEvery, notes: p.notes, lastWatered: '' }
      : { name: '', location: '', waterEvery: 7, fertEvery: 0, notes: '', lastWatered: '' };
    formError = false;
  }
  async function save(): Promise<void> {
    const id = editing;
    if (!id) return;
    if (form.waterEvery === null || !Number.isInteger(form.waterEvery) || form.waterEvery < 1) {
      formError = true;
      return;
    }
    formError = false;
    const body = { name: form.name, location: form.location, waterEvery: form.waterEvery, fertEvery: form.fertEvery ?? 0, notes: form.notes };
    await (id === 'new' ? api.post('/plants', form.lastWatered ? { ...body, lastWatered: form.lastWatered } : body) : api.patch(`/plants/${id}`, body));
    editing = null;
  }
  async function loadHistory(id: string): Promise<void> {
    if (history?.id === id) {
      history = null;
      return;
    }
    history = { id, entries: (await api.get(`/plants/${id}/history`)) as HistoryEntry[] };
  }
  async function act(id: string, what: 'water' | 'fertilize' | 'undo'): Promise<void> {
    await api.post(`/plants/${id}/${what}`);
    if (history?.id === id) history = { id, entries: (await api.get(`/plants/${id}/history`)) as HistoryEntry[] };
  }
</script>

<section>
  <h2>{t('m.plants.detail', 'Plants')}</h2>
  {#if !data || data.plants.length === 0}
    <Empty text={t('m.plants.none', 'No plants yet')} />
  {:else}
    <ul>
      {#each data.plants as p (p.id)}
        {@const w = statusOf(p.waterDays)}
        <li>
          <strong data-user>{p.name}</strong>
          {#if p.location}<span data-user>{p.location}</span>{/if}
          <div>
            {t('m.plants.water', 'Water')}:
            <span data-value>
              {w.kind === 'overdue'
                ? t('m.plants.overdueBy', 'overdue by {n} d', { n: w.n })
                : w.kind === 'today'
                  ? t('m.plants.dueToday', 'due today')
                  : t('m.plants.dueIn', 'due in {n} d', { n: w.n })}
            </span>
            {#if p.lastWatered}
              ({t('m.plants.last', 'last')} <span data-value>{stamp(p.lastWatered)}</span>{#if p.lastWateredBy}
                {t('m.plants.by', 'by')} <span data-user>{p.lastWateredBy}</span>{/if})
            {/if}
          </div>
          {#if p.fertDays !== null}
            {@const f = statusOf(p.fertDays)}
            <div>
              {t('m.plants.fertilize', 'Fertilize')}:
              <span data-value>
                {f.kind === 'overdue'
                  ? t('m.plants.overdueBy', 'overdue by {n} d', { n: f.n })
                  : f.kind === 'today'
                    ? t('m.plants.dueToday', 'due today')
                    : t('m.plants.dueIn', 'due in {n} d', { n: f.n })}
              </span>
              {#if p.lastFertilized}
                ({t('m.plants.last', 'last')} <span data-value>{stamp(p.lastFertilized)}</span>{#if p.lastFertilizedBy}
                  {t('m.plants.by', 'by')} <span data-user>{p.lastFertilizedBy}</span>{/if})
              {/if}
            </div>
          {/if}
          {#if p.notes}<p data-user>{p.notes}</p>{/if}
          <div>
            <Button size="sm" onclick={() => void run(() => loadHistory(p.id))}>{t('m.plants.history', 'History')}</Button>
            {#if level === 'edit' && isOwner}
              <span data-edit>
                <Button size="sm" onclick={() => void run(() => act(p.id, 'water'))}>{t('m.plants.watered', 'Watered')}</Button>
                {#if p.fertDays !== null}
                  <Button size="sm" onclick={() => void run(() => act(p.id, 'fertilize'))}>{t('m.plants.fertilized', 'Fertilized')}</Button>
                {/if}
                <Button size="sm" onclick={() => void run(() => act(p.id, 'undo'))}>{t('m.plants.undo', 'Undo last')}</Button>
                <Button size="sm" onclick={() => startEdit(p)}>{t('m.plants.edit', 'Edit')}</Button>
                <ConfirmButton
                  size="sm"
                  label={t('m.plants.delete', 'Delete')}
                  confirmLabel={t('m.plants.confirmDelete', 'Really delete?')}
                  onconfirm={() => void run(() => api.delete(`/plants/${p.id}`))}
                />
              </span>
            {/if}
          </div>
          {#if history?.id === p.id}
            {#if history.entries.length === 0}
              <p>{t('m.plants.noHistory', 'Nothing recorded yet')}</p>
            {:else}
              <ul>
                {#each history.entries as e (e.id)}
                  <li>
                    {e.kind === 'water' ? t('m.plants.watered', 'Watered') : t('m.plants.fertilized', 'Fertilized')}
                    <span data-value>{stamp(e.at)}</span>
                    {#if e.by}<span data-user>{e.by}</span>{/if}
                  </li>
                {/each}
              </ul>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if level === 'edit' && isOwner}
    <div data-edit>
      {#if editing}
        <form
          onsubmit={(e) => {
            e.preventDefault();
            void run(save);
          }}
        >
          <label>{t('m.plants.name', 'Name')}<input bind:value={form.name} maxlength="80" required /></label>
          <label>{t('m.plants.location', 'Location')}<input bind:value={form.location} maxlength="80" /></label>
          <label>{t('m.plants.waterEvery', 'Water every (days)')}<input type="number" min="1" max="3650" bind:value={form.waterEvery} required /></label>
          <label>{t('m.plants.fertEvery', 'Fertilize every (days, 0 = never)')}<input type="number" min="0" max="3650" bind:value={form.fertEvery} /></label>
          {#if editing === 'new'}
            <label>{t('m.plants.lastWatered', 'Last watered (optional)')}<input type="date" bind:value={form.lastWatered} /></label>
          {/if}
          {#if formError}<p role="alert">{t('m.plants.waterEveryInvalid', 'Enter how often to water (whole days, at least 1).')}</p>{/if}
          <label>{t('m.plants.notes', 'Notes')}<textarea bind:value={form.notes} maxlength="1000"></textarea></label>
          <Button type="submit">{t('m.plants.save', 'Save')}</Button>
          <Button type="button" onclick={() => (editing = null)}>{t('m.plants.cancel', 'Cancel')}</Button>
        </form>
      {:else}
        <Button onclick={() => startEdit(null)}>{t('m.plants.add', 'Add plant')}</Button>
      {/if}
    </div>
  {/if}
  {#if failed}<InlineError message={t('m.plants.failed', 'Could not save.')} />{/if}
  <Button onclick={() => close()}>{t('m.plants.close', 'Close')}</Button>
</section>
