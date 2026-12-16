<script lang="ts">
  // Meters detail: per meter the 12-month chart, projection and readings; edit controls (data-edit) only at level edit.
  import { onMount, untrack } from 'svelte';
  import type { DetailProps } from '@dash/contract';
  import { Button, Chart, ConfirmButton, Empty, InlineError, serial } from '@dash/ui';
  import { METER_KINDS, type MeterKind, type Overview, type Snapshot, type WireMeter } from '../manifest.js';
  import { formatDateTime, formatMilli, formatMoney, formatMonth, normalizeDecimal, readingPreview, wallToIso } from './format.js';

  let { data, level, isOwner, api, t, locale, timeZone }: DetailProps<Snapshot> = $props();

  const canEdit = $derived(level === 'edit' && isOwner);
  let overview = $state.raw<Overview | null>(null);
  let failed = $state(false);
  let message = $state('');
  let busy = $state(false);

  const kindNames: Record<MeterKind, string> = $derived({
    electricity: t('m.meters.kind.electricity', 'Electricity'),
    gas: t('m.meters.kind.gas', 'Gas'),
    water: t('m.meters.kind.water', 'Water'),
    heat: t('m.meters.kind.heat', 'Heat'),
    custom: t('m.meters.kind.custom', 'Other'),
  });

  async function load(): Promise<void> {
    try {
      overview = await api.get<Overview>('/overview');
      failed = false;
    } catch {
      failed = true;
    }
  }

  onMount(() => void load());
  // A pushed snapshot means something changed: reload the details.
  let seen = untrack(() => JSON.stringify(data));
  $effect(() => {
    const next = JSON.stringify(data);
    if (next !== seen) {
      seen = next;
      untrack(() => void load());
    }
  });

  const reasons = $derived<Record<string, string>>({
    lower: t('m.meters.err.lower', 'The reading is lower than the previous one. Tick "Meter replaced" if the meter was swapped.'),
    higher: t('m.meters.err.higher', 'The reading is higher than a later reading.'),
    future: t('m.meters.err.future', 'A reading cannot be in the future.'),
    replacement: t('m.meters.err.replacement', 'Deleting this replacement would leave a falling reading.'),
  });
  function explain(err: unknown): string {
    const reason = (err as { details?: { reason?: string } } | null)?.details?.reason;
    return (reason && reasons[reason]) || t('m.meters.failed', 'Could not save.');
  }

  const run = serial(async (fn: () => Promise<unknown>): Promise<boolean> => {
    busy = true;
    message = '';
    try {
      await fn();
      await load();
      return true;
    } catch (err) {
      message = explain(err);
      return false;
    } finally {
      busy = false;
    }
  });

  // Add reading, per meter
  let valueOf = $state<Record<string, string>>({});
  let atOf = $state<Record<string, string>>({});
  let replacedOf = $state<Record<string, boolean>>({});
  let confirmedOf = $state<Record<string, boolean>>({});
  const previewOf = (m: WireMeter) => readingPreview(valueOf[m.id] ?? '', m.latestMilli);
  async function addReading(m: WireMeter): Promise<void> {
    if (previewOf(m).suspicious && !confirmedOf[m.id]) return;
    const at = atOf[m.id] ? wallToIso(atOf[m.id] as string, timeZone) : null;
    const ok = await run(() =>
      api.post(`/meters/${m.id}/readings`, {
        value: normalizeDecimal(valueOf[m.id] ?? ''),
        replaced: replacedOf[m.id] ?? false,
        ...(at ? { at } : {}),
      }),
    );
    if (ok) {
      valueOf[m.id] = '';
      atOf[m.id] = '';
      replacedOf[m.id] = false;
      confirmedOf[m.id] = false;
    }
  }

  // Edit meter
  let editing = $state<string | null>(null);
  let eName = $state('');
  let eKind = $state<MeterKind>('electricity');
  let eUnit = $state('');
  let ePrice = $state('');
  let eFee = $state('');
  function startEdit(m: WireMeter): void {
    editing = m.id;
    eName = m.name;
    eKind = m.kind;
    eUnit = m.unit;
    ePrice = m.price ?? '';
    eFee = m.baseFee;
  }
  async function saveEdit(m: WireMeter): Promise<void> {
    const ok = await run(() =>
      api.patch(`/meters/${m.id}`, {
        name: eName,
        kind: eKind,
        unit: eUnit,
        price: ePrice.trim() === '' ? null : normalizeDecimal(ePrice),
        baseFee: eFee.trim() === '' ? '0' : normalizeDecimal(eFee),
      }),
    );
    if (ok) editing = null;
  }

  // Add meter
  let name = $state('');
  let kind = $state<MeterKind>('electricity');
  let unit = $state('kWh');
  let price = $state('');
  let fee = $state('');
  async function addMeter(): Promise<void> {
    const ok = await run(() =>
      api.post('/meters', {
        name,
        kind,
        unit,
        price: price.trim() === '' ? null : normalizeDecimal(price),
        baseFee: fee.trim() === '' ? '0' : normalizeDecimal(fee),
      }),
    );
    if (ok) {
      name = '';
      price = '';
      fee = '';
    }
  }
</script>

<section>
  <h2>{t('m.meters.detail', 'Meters')}</h2>
  {#if failed}<InlineError message={t('m.meters.loadFailed', 'Could not load the meters.')} onretry={load} />{/if}
  {#if message}<InlineError message={message} />{/if}

  {#if overview && overview.meters.length === 0}
    <Empty text={t('m.meters.empty', 'No meters yet')} />
  {/if}

  {#each overview?.meters ?? [] as m (m.id)}
    <article aria-labelledby={`mt-${m.id}`}>
      <h3 id={`mt-${m.id}`}><span data-user>{m.name}</span> <span>{kindNames[m.kind]}</span></h3>
      <dl>
        <div>
          <dt>{t('m.meters.thisMonth', 'This month')}</dt>
          <dd data-value>{m.monthMilli === null ? '–' : `~${formatMilli(m.monthMilli, locale)} ${m.unit}`}</dd>
        </div>
        <div>
          <dt>{t('m.meters.avgPerDay', 'Average per day')}</dt>
          <dd data-value>{m.avgPerDayMilli === null ? '–' : `${formatMilli(m.avgPerDayMilli, locale)} ${m.unit}`}</dd>
        </div>
        <div>
          <dt>{t('m.meters.projectedYear', 'Projected per year')}</dt>
          <dd data-value>{m.projectedYearMilli === null ? '–' : `${formatMilli(m.projectedYearMilli, locale)} ${m.unit}`}</dd>
        </div>
        <div>
          <dt>{t('m.meters.projectedCost', 'Projected cost per year')}</dt>
          <dd data-value>{m.projectedYearCostCents === null ? '–' : formatMoney(m.projectedYearCostCents, overview?.currency ?? 'EUR', locale)}</dd>
        </div>
      </dl>

      <Chart
        kind="bar"
        series={[{ label: m.name, points: m.months.map((p) => [Date.parse(`${p.month}-01T00:00:00Z`), p.milli === null ? null : p.milli / 1000]) }]}
        unit={m.unit}
        height={140}
        {locale}
        timeZone="UTC"
        ariaLabel={t('m.meters.chartLabel', 'Consumption of the last 12 months')}
      />
      <ul class="months">
        {#each m.months.filter((p) => p.milli !== null) as p (p.month)}
          <li>
            <span data-value>{formatMonth(p.month, locale)}</span>
            <span data-value>{formatMilli(p.milli ?? 0, locale)} {m.unit}</span>
            {#if p.costCents !== null}<span data-value>{formatMoney(p.costCents, overview?.currency ?? 'EUR', locale)}</span>{/if}
            {#if p.partial}<span>{t('m.meters.partial', 'partial')}</span>{/if}
          </li>
        {/each}
      </ul>

      {#if canEdit}
        <form
          data-edit
          onsubmit={(e) => {
            e.preventDefault();
            void addReading(m);
          }}
        >
          <label>
            {t('m.meters.value', 'Reading')} ({m.unit})
            <input inputmode="decimal" bind:value={valueOf[m.id]} required data-edit />
          </label>
          {#if previewOf(m).milli !== null}
            {@const pv = previewOf(m)}
            <p class="preview">
              <span data-value>= {formatMilli(pv.milli ?? 0, locale)} {m.unit}{#if m.latestMilli !== null}, {(pv.milli ?? 0) >= m.latestMilli ? '+' : ''}{formatMilli((pv.milli ?? 0) - m.latestMilli, locale)}{/if}</span>
              {#if m.latestMilli !== null}<span>{t('m.meters.sinceLast', 'since last')}</span>{/if}
            </p>
            {#if pv.suspicious}
              <label class="confirm">
                <input type="checkbox" bind:checked={confirmedOf[m.id]} data-edit />
                <span>{t('m.meters.confirmValue', 'Yes, this is not a thousands separator:')} <span data-value>{formatMilli(pv.milli ?? 0, locale)} {m.unit}</span></span>
              </label>
            {/if}
          {/if}
          <label>
            {t('m.meters.at', 'Time (optional)')}
            <input type="datetime-local" bind:value={atOf[m.id]} data-edit />
          </label>
          <label>
            <input type="checkbox" bind:checked={replacedOf[m.id]} data-edit />
            {t('m.meters.replaced', 'Meter replaced')}
          </label>
          <Button type="submit" {busy} data-edit>{t('m.meters.addReading', 'Add reading')}</Button>
        </form>
      {/if}

      <ul class="readings">
        {#each m.readings as r (r.id)}
          <li>
            <span data-value>{formatDateTime(r.at, locale, timeZone)}</span>
            <span data-value>{r.value} {m.unit}</span>
            {#if r.deltaMilli !== null}<span data-value>+{formatMilli(r.deltaMilli, locale)}</span>{/if}
            <span data-user>{r.who}</span>
            {#if r.replaced}<span>{t('m.meters.replacedTag', 'replaced')}</span>{/if}
            {#if canEdit}
              <ConfirmButton
                size="sm"
                label={t('m.meters.delete', 'Delete')}
                confirmLabel={t('m.meters.deleteSure', 'Delete?')}
                ariaLabel={t('m.meters.deleteReading', 'Delete reading')}
                onconfirm={async () => { await run(() => api.delete(`/meters/${m.id}/readings/${r.id}`)); }}
              />
            {/if}
          </li>
        {/each}
      </ul>

      {#if canEdit && editing === m.id}
        <form
          data-edit
          onsubmit={(e) => {
            e.preventDefault();
            void saveEdit(m);
          }}
        >
          <label>{t('m.meters.name', 'Name')}<input bind:value={eName} maxlength="60" required data-edit /></label>
          <label>
            {t('m.meters.kind', 'Kind')}
            <select bind:value={eKind} data-edit>
              {#each METER_KINDS as k (k)}<option value={k}>{kindNames[k]}</option>{/each}
            </select>
          </label>
          <label>{t('m.meters.unit', 'Unit')}<input bind:value={eUnit} maxlength="16" required data-edit /></label>
          <label>{t('m.meters.price', 'Price per unit (optional)')}<input inputmode="decimal" bind:value={ePrice} data-edit /></label>
          <label>{t('m.meters.baseFee', 'Monthly base fee (optional)')}<input inputmode="decimal" bind:value={eFee} data-edit /></label>
          <Button type="submit" {busy} data-edit>{t('m.meters.save', 'Save')}</Button>
          <Button type="button" variant="ghost" onclick={() => (editing = null)} data-edit>{t('m.meters.cancel', 'Cancel')}</Button>
        </form>
      {:else if canEdit}
        <Button type="button" size="sm" variant="ghost" onclick={() => startEdit(m)} data-edit>{t('m.meters.editMeter', 'Edit meter')}</Button>
      {/if}

      {#if canEdit}
        <ConfirmButton
          size="sm"
          label={t('m.meters.deleteMeter', 'Delete meter')}
          confirmLabel={t('m.meters.deleteMeterSure', 'Delete meter and readings?')}
          onconfirm={async () => { await run(() => api.delete(`/meters/${m.id}`)); }}
        />
      {/if}
    </article>
  {/each}

  {#if canEdit}
    <form
      data-edit
      class="new"
      onsubmit={(e) => {
        e.preventDefault();
        void addMeter();
      }}
    >
      <h3>{t('m.meters.newMeter', 'New meter')}</h3>
      <label>{t('m.meters.name', 'Name')}<input bind:value={name} maxlength="60" required data-edit /></label>
      <label>
        {t('m.meters.kind', 'Kind')}
        <select bind:value={kind} data-edit>
          {#each METER_KINDS as k (k)}<option value={k}>{kindNames[k]}</option>{/each}
        </select>
      </label>
      <label>{t('m.meters.unit', 'Unit')}<input bind:value={unit} maxlength="16" required data-edit /></label>
      <label>{t('m.meters.price', 'Price per unit (optional)')}<input inputmode="decimal" bind:value={price} data-edit /></label>
      <label>{t('m.meters.baseFee', 'Monthly base fee (optional)')}<input inputmode="decimal" bind:value={fee} data-edit /></label>
      <Button type="submit" {busy} data-edit>{t('m.meters.addMeter', 'Add meter')}</Button>
    </form>
  {/if}
</section>

<style>
  article { margin-block: 1em; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(10em, 1fr)); gap: 0.5em; margin: 0.5em 0; }
  dt { opacity: 0.8; }
  dd { margin: 0; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 0.25em 0.75em; align-items: baseline; }
  form { display: flex; flex-wrap: wrap; gap: 0.5em; align-items: end; margin-block: 0.75em; }
  label { display: flex; flex-direction: column; gap: 0.2em; }
</style>
