<script lang="ts">
  // Reading detail: yearly goal, books being read (log pages), a 30-day pages chart, all books with status/rating, and an
  // add form with optional ISBN lookup. Only the owner at edit level gets controls; others see the snapshot.
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import { STATUSES, type BookView, type Lookup, type Overview, type Settings, type Snapshot, type Status } from '../manifest.js';

  let { data: pushed, level, isOwner, api, t, locale, timeZone, close }: DetailProps<Snapshot, Settings> = $props();

  let overview = $state.raw<Overview | undefined>(undefined);
  let loadFailed = $state(false);
  let busy = $state(false);
  let failed = $state(false);
  let lookupMsg = $state('');
  let pages = $state<Record<string, string>>({});
  let form = $state({ isbn: '', title: '', author: '', totalPages: '', status: 'want' as Status });

  const canEdit = $derived(level === 'edit' && isOwner);
  const number = $derived(new Intl.NumberFormat(locale));
  const statusLabel = $derived<Record<Status, string>>({
    want: t('m.reading.status.want', 'Want to read'),
    reading: t('m.reading.status.reading', 'Reading'),
    finished: t('m.reading.status.finished', 'Finished'),
    abandoned: t('m.reading.status.abandoned', 'Abandoned'),
  });
  const books = $derived(overview?.books ?? []);
  const reading = $derived(overview ? books.filter((b) => b.status === 'reading') : (pushed?.reading ?? []));
  const goal = $derived(overview?.goal ?? pushed?.goal ?? 0);
  const finished = $derived(overview?.finishedThisYear ?? pushed?.finishedThisYear ?? 0);
  const year = $derived(overview?.year ?? pushed?.year ?? 0);
  const points = $derived(
    (overview?.days ?? []).map((d): [number, number] => [Date.parse(`${d.date}T12:00:00Z`) / 1000, d.pages]),
  );

  $effect(() => {
    if (!isOwner) return;
    let alive = true;
    void api.get<Overview>('/overview').then(
      (res) => {
        if (alive) {
          overview = res;
          loadFailed = false;
        }
      },
      () => {
        if (alive) loadFailed = true;
      },
    );
    return () => {
      alive = false;
    };
  });

  // Requests run one after another, so each answer is the state after all earlier changes.
  let lastWork = $state<(() => Promise<Overview | undefined>) | null>(null);
  const send = serial(async (work: () => Promise<Overview | undefined>): Promise<void> => {
    lastWork = work;
    busy = true;
    failed = false;
    try {
      overview = (await work()) ?? (await api.get<Overview>('/overview'));
    } catch {
      failed = true; // a svelte:boundary does not catch async errors: handle your own rejections
    } finally {
      busy = false;
    }
  });
  const retry = async (): Promise<void> => {
    if (lastWork) await send(lastWork);
  };

  function logPages(b: { id: string }, event: SubmitEvent): void {
    event.preventDefault();
    const n = Number(pages[b.id] ?? '');
    if (!Number.isInteger(n) || n < 1) return;
    void send(async () => {
      const res = await api.post<Overview>(`/books/${b.id}/sessions`, { pages: n });
      pages = { ...pages, [b.id]: '' };
      return res;
    });
  }

  function patch(b: BookView, body: Record<string, unknown>): void {
    void send(() => api.patch<Overview>(`/books/${b.id}`, body));
  }

  function undo(b: BookView): void {
    void send(() => api.post<Overview>(`/books/${b.id}/sessions/undo`));
  }

  function remove(b: BookView): void {
    void send(async () => {
      await api.delete(`/books/${b.id}`);
      return undefined;
    });
  }

  async function lookup(): Promise<void> {
    lookupMsg = '';
    try {
      const res = await api.get<Lookup>('/lookup', { isbn: form.isbn });
      form.title = res.title;
      form.author = res.author;
      form.totalPages = res.pages === null ? '' : String(res.pages);
      lookupMsg = 'ok';
    } catch {
      lookupMsg = 'fail';
    }
  }

  function add(event: SubmitEvent): void {
    event.preventDefault();
    const total = Number(form.totalPages);
    if (form.title.trim() === '' || !Number.isInteger(total) || total < 1) {
      lastWork = null;
      failed = true;
      return;
    }
    const body = { title: form.title, author: form.author, totalPages: total, status: form.status };
    void send(async () => {
      const res = await api.post<Overview>('/books', body);
      form = { isbn: '', title: '', author: '', totalPages: '', status: 'want' };
      lookupMsg = '';
      return res;
    });
  }
</script>

<section class="detail">
  <h2>{t('m.reading.detail', 'Reading')}</h2>

  {#if goal > 0}
    <p>
      {t('m.reading.goalLabel', 'Goal {year}', { year })}: <span data-value>{finished}/{goal}</span>
      <progress max={goal} value={Math.min(finished, goal)} aria-label={t('m.reading.goalProgress', 'Books finished toward the yearly goal')}></progress>
    </p>
  {:else if overview || pushed}
    <p>{t('m.reading.finishedThisYear', 'Finished in {year}', { year })}: <span data-value>{finished}</span></p>
  {/if}
  {#if overview}
    <p>{t('m.reading.pagesToday', 'Pages today')}: <span data-value>{number.format(overview.pagesToday)}</span> · {t('m.reading.pagesYear', 'Pages this year')}: <span data-value>{number.format(overview.pagesThisYear)}</span></p>
  {/if}

  <h3>{t('m.reading.current', 'Currently reading')}</h3>
  {#if reading.length === 0}
    <Empty text={t('m.reading.nothing', 'No book in progress.')} />
  {:else}
    <ul class="plain">
      {#each reading as b (b.id)}
        <li class="book">
          <span data-user>{b.title}</span> <span class="muted" data-user>{b.author}</span>
          <progress max={b.totalPages} value={b.currentPage} aria-label={t('m.reading.progress', 'Reading progress')}></progress>
          <span class="muted" data-value>{number.format(b.currentPage)}/{number.format(b.totalPages)}</span>
          {#if canEdit}
            <form data-edit onsubmit={(e) => logPages(b, e)}>
              <label>
                {t('m.reading.pagesRead', 'Pages read')}
                <input type="number" inputmode="numeric" min="1" max="5000" bind:value={pages[b.id]} required />
              </label>
              <Button type="submit" {busy}>{t('m.reading.log', 'Log')}</Button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if overview}
    <h3>{t('m.reading.last30', 'Pages per day, last 30 days')}</h3>
    <Chart kind="bar" series={[{ label: t('m.reading.pages', 'Pages'), points }]} unit=" p" height={120} {locale} {timeZone} ariaLabel={t('m.reading.chart', 'Pages read per day, last 30 days')} />

    <h3>{t('m.reading.books', 'Books')}</h3>
    {#if books.length === 0}
      <Empty text={t('m.reading.none', 'No books yet.')} />
    {:else}
      <ul class="plain">
        {#each books as b (b.id)}
          <li class="book">
            <span data-user>{b.title}</span> <span class="muted" data-user>{b.author}</span>
            <span class="muted"><span data-value>{number.format(b.currentPage)}/{number.format(b.totalPages)}</span> {t('m.reading.pages', 'Pages')}{#if b.startedOn} · {t('m.reading.startedOn', 'Started')} <span data-value>{b.startedOn}</span>{/if}{#if b.finishedOn} · {t('m.reading.finishedOn', 'Finished')} <span data-value>{b.finishedOn}</span>{/if}</span>
            {#if canEdit}
              <span class="row" data-edit>
                <label>
                  {t('m.reading.statusLabel', 'Status')}
                  <select value={b.status} disabled={busy} onchange={(e) => patch(b, { status: e.currentTarget.value })}>
                    {#each STATUSES as s (s)}<option value={s}>{statusLabel[s]}</option>{/each}
                  </select>
                </label>
                <label>
                  {t('m.reading.rating', 'Rating')}
                  <select value={b.rating === null ? '' : String(b.rating)} disabled={busy} onchange={(e) => patch(b, { rating: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}>
                    <option value="">{t('m.reading.noRating', 'No rating')}</option>
                    {#each [1, 2, 3, 4, 5] as n (n)}<option value={String(n)} data-value>{n}</option>{/each}
                  </select>
                </label>
                <label>
                  {t('m.reading.currentPage', 'Current page')}
                  <input type="number" inputmode="numeric" min="0" max={b.totalPages} value={b.currentPage} disabled={busy} onchange={(e) => patch(b, { currentPage: Number(e.currentTarget.value) })} />
                </label>
                <label>
                  {t('m.reading.startedOn', 'Started')}
                  <input type="date" value={b.startedOn ?? ''} disabled={busy} onchange={(e) => patch(b, { startedOn: e.currentTarget.value === '' ? null : e.currentTarget.value })} />
                </label>
                {#if b.status === 'finished'}
                  <label>
                    {t('m.reading.finishedOn', 'Finished')}
                    <input type="date" value={b.finishedOn ?? ''} disabled={busy} onchange={(e) => patch(b, { finishedOn: e.currentTarget.value === '' ? null : e.currentTarget.value })} />
                  </label>
                {/if}
                <Button disabled={busy} onclick={() => undo(b)}>{t('m.reading.undo', 'Undo last session')}</Button>
                <ConfirmButton label={t('m.reading.remove', 'Remove')} confirmLabel={t('m.reading.removeConfirm', 'Remove book?')} disabled={busy} onconfirm={() => remove(b)} />
              </span>
            {:else}
              <span class="muted">{statusLabel[b.status]}{#if b.rating !== null} · <span data-value>{b.rating}/5</span>{/if}</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
  {#if loadFailed}<InlineError message={t('m.reading.loadFailed', 'Could not load your books.')} />{/if}

  {#if canEdit}
    <form class="add" data-edit onsubmit={add}>
      <h3>{t('m.reading.addBook', 'Add a book')}</h3>
      <div class="row">
        <label>{t('m.reading.isbn', 'ISBN')}<input bind:value={form.isbn} maxlength="24" /></label>
        <Button type="button" onclick={() => void lookup()} disabled={form.isbn.trim() === ''}>{t('m.reading.lookup', 'Look up')}</Button>
      </div>
      {#if lookupMsg === 'fail'}<p role="alert">{t('m.reading.lookupFailed', 'No suggestion found for this ISBN.')}</p>{/if}
      <label>{t('m.reading.titleLabel', 'Title')}<input bind:value={form.title} maxlength="200" required /></label>
      <label>{t('m.reading.authorLabel', 'Author')}<input bind:value={form.author} maxlength="120" /></label>
      <label>{t('m.reading.totalPages', 'Total pages')}<input type="number" inputmode="numeric" min="1" max="100000" bind:value={form.totalPages} required /></label>
      <label>
        {t('m.reading.statusLabel', 'Status')}
        <select bind:value={form.status}>
          {#each STATUSES as s (s)}<option value={s}>{statusLabel[s]}</option>{/each}
        </select>
      </label>
      <Button type="submit" variant="primary" {busy}>{t('m.reading.add', 'Add')}</Button>
    </form>
  {/if}
  {#if failed}<InlineError message={t('m.reading.saveFailed', 'Could not save your change.')} onretry={lastWork ? retry : undefined} />{/if}
  <Button onclick={() => close()}>{t('m.reading.close', 'Close')}</Button>
</section>

<style>
  .detail { color: var(--db-fg); font-family: var(--db-font-body); display: grid; gap: 0.6rem; }
  h2 { margin: 0; font-family: var(--db-font-heading); font-size: 1.1rem; }
  h3 { margin: 0; font-size: 1rem; }
  p { margin: 0.2rem 0; }
  ul.plain { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
  .book { display: grid; gap: 0.25rem; padding-bottom: 0.5rem; border-bottom: 1px solid var(--db-border-color, #c9ced6); }
  .muted { color: var(--db-muted); font-size: 0.9em; }
  progress { width: 100%; height: 0.6rem; accent-color: var(--db-accent); }
  .row, form { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: end; }
  .add { display: grid; gap: 0.5rem; }
  label { display: grid; gap: 0.2rem; }
  input, select { min-height: 2.2rem; font: inherit; }
  @media (pointer: coarse) { input, select { min-height: 44px; } }
</style>
