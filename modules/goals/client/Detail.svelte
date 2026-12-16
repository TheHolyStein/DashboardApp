<script lang="ts">
  // Goals detail: list with pace and milestones, and (owner, edit) forms to add/edit a goal, log progress, see the entry
  // history and delete. Someone else's page (isOwner false) shows the owner's snapshot read-only.
  import type { DetailProps } from '@dash/contract';
  import { Button, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import type { Entry, GoalList, GoalView, Settings, Snapshot } from '../manifest.js';
  import Bar from './Bar.svelte';
  import Status from './Status.svelte';

  let { data: pushed, level, isOwner, api, t, locale, close }: DetailProps<Snapshot, Settings> = $props();

  type Form = { id: string | null; title: string; unit: string; target: string; start: string; deadline: string; shared: boolean; ms: { label: string; at: string }[] };

  let list = $state.raw<GoalList | undefined>(undefined);
  let loadFailed = $state(false);
  let busy = $state(false);
  let failed = $state(false);
  let limitHit = $state(false);
  let form = $state<Form | null>(null);
  let logFor = $state<string | null>(null);
  let amount = $state('');
  let note = $state('');
  let day = $state('');
  let historyFor = $state<string | null>(null);
  let history = $state.raw<Entry[]>([]);

  const canEdit = $derived(level === 'edit' && isOwner);
  const nf = $derived(new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
  const date = (d: string): string => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

  async function load(): Promise<void> {
    try {
      list = await api.get<GoalList>('/goals');
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }

  $effect(() => {
    if (!isOwner) return;
    void load();
  });

  let lastWork = $state<(() => Promise<void>) | null>(null);
  // Requests run one after another so each answer reflects all earlier changes.
  const send = serial(async (work: () => Promise<void>): Promise<void> => {
    lastWork = work;
    busy = true;
    failed = false;
    limitHit = false;
    try {
      await work();
    } catch (err) {
      failed = true;
      limitHit = (err as { details?: { limit?: unknown } } | null)?.details?.limit !== undefined; // a svelte:boundary does not catch async errors: handle your own rejections
    } finally {
      busy = false;
    }
  });
  const retry = async (): Promise<void> => {
    if (lastWork) await send(lastWork);
  };

  async function loadHistory(id: string): Promise<void> {
    history = await api.get<Entry[]>(`/goals/${id}/entries`);
  }

  function toggleHistory(id: string): void {
    if (historyFor === id) {
      historyFor = null;
      return;
    }
    historyFor = id;
    void send(() => loadHistory(id));
  }

  function blank(): Form {
    return { id: null, title: '', unit: '', target: '', start: '', deadline: '', shared: false, ms: [] };
  }
  function edit(g: GoalView): void {
    form = {
      id: g.id,
      title: g.title,
      unit: g.unit,
      target: String(g.target),
      start: g.start,
      deadline: g.deadline,
      shared: g.shared,
      ms: g.milestones.map((m) => ({ label: m.label, at: String(m.at) })),
    };
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    const f = form;
    if (!f) return;
    const target = Number(f.target);
    const ms = f.ms.map((m) => ({ label: m.label.trim(), at: Number(m.at) }));
    if (f.title.trim() === '' || !(target > 0) || f.deadline === '' || ms.some((m) => m.label === '' || !(m.at > 0))) {
      lastWork = null;
      failed = true;
      return;
    }
    const body = { title: f.title.trim(), unit: f.unit.trim(), target, deadline: f.deadline, shared: f.shared, milestones: ms, ...(f.start ? { start: f.start } : {}) };
    void send(async () => {
      list = f.id ? await api.patch<GoalList>(`/goals/${f.id}`, body) : await api.post<GoalList>('/goals', body);
      form = null;
    });
  }

  function log(event: SubmitEvent, id: string): void {
    event.preventDefault();
    const n = Number(amount);
    if (!Number.isFinite(n) || n === 0) {
      lastWork = null;
      failed = true;
      return;
    }
    void send(async () => {
      list = await api.post<GoalList>(`/goals/${id}/entries`, { amount: n, note, ...(day ? { date: day } : {}) });
      amount = '';
      note = '';
      day = '';
      logFor = null;
      if (historyFor === id) await loadHistory(id);
    });
  }

  function removeGoal(id: string): void {
    void send(async () => {
      await api.delete(`/goals/${id}`);
      if (historyFor === id) historyFor = null;
      await load();
    });
  }
  function removeEntry(goalId: string, entryId: string): void {
    void send(async () => {
      await api.delete(`/goals/${goalId}/entries/${entryId}`);
      await Promise.all([load(), loadHistory(goalId)]);
    });
  }
</script>

<section class="detail">
  <h2>{t('m.goals.detail', 'Goals')}</h2>

  {#if !isOwner}
    {#if pushed}
      {#each pushed.goals as g (g.id)}
        <article class="goal">
          <h3><span data-user>{g.title}</span></h3>
          <Bar percent={g.percent} expected={g.target > 0 ? (g.expected / g.target) * 100 : 0} label={g.title} done={g.done} />
          <p><span data-value>{nf.format(g.progress)} / {nf.format(g.target)}</span> <span data-user>{g.unit}</span> · <Status goal={g} {t} {locale} /></p>
        </article>
      {:else}
        <Empty text={t('m.goals.none', 'No goals yet.')} />
      {/each}
    {:else}
      <p>{t('m.goals.loading', 'Loading')}</p>
    {/if}
  {:else if list}
    {#each list.goals as g (g.id)}
      <article class="goal">
        <h3>
          <span data-user>{g.title}</span>
          {#if !g.mine}<span class="who">{t('m.goals.sharedBy', 'shared by')} <span data-user>{g.ownerName}</span></span>
          {:else if g.shared}<span class="who">{t('m.goals.shared', 'shared')}</span>{/if}
        </h3>
        <Bar percent={g.percent} expected={g.target > 0 ? (g.expected / g.target) * 100 : 0} label={g.title} done={g.done} />
        <p>
          <span data-value>{nf.format(g.progress)} / {nf.format(g.target)}</span> <span data-user>{g.unit}</span>
          · <span data-value>{nf.format(g.percent)}%</span> · <Status goal={g} {t} {locale} />
        </p>
        <p class="muted">{t('m.goals.deadline', 'Deadline')} <span data-value>{date(g.deadline)}</span></p>
        {#if g.milestones.length > 0}
          <ul class="ms">
            {#each g.milestones as m (m.id)}
              <li class:reached={m.reached}>
                <span aria-hidden="true">{m.reached ? '●' : '○'}</span>
                <span data-user>{m.label}</span>
                <span data-value>{nf.format(m.at)}</span> <span data-user>{g.unit}</span>
                {#if m.reached}<span class="muted">{t('m.goals.reached', 'reached')}</span>{/if}
              </li>
            {/each}
          </ul>
        {/if}

        <div class="actions">
          {#if g.mine && canEdit}
            <span data-edit>
              <Button size="sm" onclick={() => { logFor = logFor === g.id ? null : g.id; }}>{t('m.goals.log', 'Log progress')}</Button>
              <Button size="sm" variant="ghost" onclick={() => edit(g)}>{t('m.goals.edit', 'Edit')}</Button>
              <ConfirmButton label={t('m.goals.delete', 'Delete')} confirmLabel={t('m.goals.deleteSure', 'Delete goal?')} size="sm" disabled={busy} onconfirm={() => removeGoal(g.id)} />
            </span>
          {/if}
          {#if g.entryCount > 0}
            <Button size="sm" variant="ghost" aria-expanded={historyFor === g.id} onclick={() => toggleHistory(g.id)}>{t('m.goals.history', 'History')}</Button>
          {/if}
        </div>

        {#if logFor === g.id && canEdit}
          <form class="form" onsubmit={(e) => log(e, g.id)}>
            <label>{t('m.goals.amount', 'Amount')}<input type="number" step="any" bind:value={amount} required data-edit /></label>
            <label>{t('m.goals.note', 'Note')}<input bind:value={note} maxlength="200" data-edit /></label>
            <label>{t('m.goals.date', 'Date')}<input type="date" bind:value={day} data-edit /></label>
            <Button type="submit" {busy} data-edit>{t('m.goals.logSave', 'Add entry')}</Button>
          </form>
        {/if}

        {#if historyFor === g.id}
          <ul class="hist">
            {#each history as e (e.id)}
              <li>
                <span data-value>{date(e.date)}</span>
                <span data-value>{e.amount > 0 ? '+' : ''}{nf.format(e.amount)}</span> <span data-user>{g.unit}</span>
                {#if e.note}<span data-user class="muted">{e.note}</span>{/if}
                {#if g.mine && canEdit}
                  <ConfirmButton label={t('m.goals.removeEntry', 'Remove')} confirmLabel={t('m.goals.removeEntrySure', 'Remove entry?')} size="sm" disabled={busy} onconfirm={() => removeEntry(g.id, e.id)} />
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </article>
    {:else}
      <Empty text={t('m.goals.none', 'No goals yet.')} />
    {/each}

    {#if canEdit}
      {#if form}
        <form class="form" onsubmit={save} data-edit>
          <h3>{form.id ? t('m.goals.editGoal', 'Edit goal') : t('m.goals.newGoal', 'New goal')}</h3>
          <label>{t('m.goals.titleLabel', 'Title')}<input bind:value={form.title} maxlength="80" required data-edit /></label>
          <label>{t('m.goals.target', 'Target')}<input type="number" step="any" min="0" bind:value={form.target} required data-edit /></label>
          <label>{t('m.goals.unit', 'Unit')}<input bind:value={form.unit} maxlength="20" data-edit /></label>
          <label>{t('m.goals.start', 'Start')}<input type="date" bind:value={form.start} data-edit /></label>
          <label>{t('m.goals.deadline', 'Deadline')}<input type="date" bind:value={form.deadline} required data-edit /></label>
          <label class="inline"><input type="checkbox" bind:checked={form.shared} data-edit /> {t('m.goals.shareLabel', 'Show to the household (read-only)')}</label>
          <fieldset>
            <legend>{t('m.goals.milestones', 'Milestones')}</legend>
            {#each form.ms as m, i (i)}
              <div class="row">
                <input aria-label={t('m.goals.msLabel', 'Milestone label')} bind:value={m.label} maxlength="60" data-edit />
                <input aria-label={t('m.goals.msAt', 'Milestone amount')} type="number" step="any" min="0" bind:value={m.at} data-edit />
                <Button size="sm" variant="ghost" type="button" onclick={() => form?.ms.splice(i, 1)}>{t('m.goals.removeMs', 'Remove')}</Button>
              </div>
            {/each}
            <Button size="sm" variant="ghost" type="button" disabled={form.ms.length >= 20} onclick={() => form?.ms.push({ label: '', at: '' })}>{t('m.goals.addMs', 'Add milestone')}</Button>
          </fieldset>
          <div class="row">
            <Button type="submit" {busy}>{t('m.goals.save', 'Save')}</Button>
            <Button type="button" variant="ghost" onclick={() => { form = null; }}>{t('m.goals.cancel', 'Cancel')}</Button>
          </div>
        </form>
      {:else}
        <span data-edit><Button onclick={() => { form = blank(); }}>{t('m.goals.add', 'Add goal')}</Button></span>
      {/if}
    {/if}
  {:else if loadFailed}
    <InlineError message={t('m.goals.loadFailed', 'Could not load your goals.')} onretry={() => load()} />
  {:else}
    <p>{t('m.goals.loading', 'Loading')}</p>
  {/if}

  {#if failed}<InlineError message={limitHit ? t('m.goals.limit', 'Limit reached: at most 100 goals, 20 milestones per goal and 2000 entries per goal.') : t('m.goals.saveFailed', 'Could not save your change.')} {...lastWork ? { onretry: retry } : {}} />{/if}
  <Button onclick={() => close()}>{t('m.goals.close', 'Close')}</Button>
</section>

<style>
  .detail { color: var(--db-fg); font-family: var(--db-font-body); display: grid; gap: 0.6rem; }
  h2 { margin: 0; font-family: var(--db-font-heading); font-size: 1.1rem; }
  h3 { margin: 0; font-size: 1rem; }
  p { margin: 0.2rem 0; }
  .muted, .who { color: var(--db-muted); font-size: 0.85em; }
  .goal { display: grid; gap: 0.35rem; padding-bottom: 0.6rem; border-bottom: 1px solid var(--db-border-color, #c9ced6); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.2rem; }
  .reached { color: var(--db-fg); }
  .actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .form { display: grid; gap: 0.5rem; }
  .form label { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
  .row { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
  fieldset { display: grid; gap: 0.4rem; border: 1px solid var(--db-border-color, #c9ced6); border-radius: var(--db-radius, 8px); }
  .hist li { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
</style>
