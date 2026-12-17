<script lang="ts">
  import type { DetailProps } from '@dash/contract';
  import { Button, Empty, Field, InlineError, formatDateTime } from '@dash/ui';
  import type { Snapshot } from '../manifest.js';
  import { SPECIES, type Species } from '../pet.js';
  import Care from './Care.svelte';
  import { levelNow, logText } from './view.js';

  let { data, level, isOwner, api, t, close, locale, timeZone }: DetailProps<Snapshot> = $props();

  let latest = $state.raw<Snapshot | null>(null);
  const snap = $derived(latest && data && latest.at > data.at ? latest : data);
  const lvl = $derived(snap ? levelNow(snap) : null);

  let name = $state('');
  let species = $state<Species>('blob');
  let seeded = $state(false);
  $effect(() => {
    if (snap && !seeded) {
      name = snap.name;
      species = snap.species;
      seeded = true;
    }
  });

  let busy = $state(false);
  let failed = $state(false);
  async function save(): Promise<void> {
    busy = true;
    failed = false;
    try {
      latest = await api.patch<Snapshot>('/pet', { name, species });
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }

  const speciesLabels = $derived<Record<Species, string>>({
    cat: t('m.pet.species.cat', 'Cat'),
    dog: t('m.pet.species.dog', 'Dog'),
    blob: t('m.pet.species.blob', 'Blob'),
  });
</script>

<section>
  <h2>{t('m.pet.detail', 'Household pet')}</h2>
  {#if snap && lvl}
    <Care data={snap} canEdit={level === 'edit' && isOwner} {api} {t} onsnapshot={(s) => (latest = s)} />
    <p class="muted">
      {t('m.pet.xp', 'Level {level}: {into} / {need} XP', { level: lvl.level, into: lvl.into, need: lvl.need })}
      · {t('m.pet.born', 'Born {date}', { date: formatDateTime(snap.bornAt, { locale, timeZone, style: 'date' }) })}
    </p>

    <h3>{t('m.pet.logTitle', 'Recent activity')}</h3>
    {#if snap.log.length === 0}
      <Empty text={t('m.pet.logEmpty', 'Nothing yet')} />
    {:else}
      <ul class="log">
        {#each snap.log as e (e.id)}
          <li>
            <span>{logText(e.kind, e.who, t)}</span>
            <span class="muted" data-value>{formatDateTime(e.at, { locale, timeZone, style: 'datetime' })}</span>
          </li>
        {/each}
      </ul>
    {/if}

    {#if level === 'edit' && isOwner}
      <form
        data-edit
        onsubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t('m.pet.name', 'Name')}>
          {#snippet children({ describedBy, invalid })}
            <input bind:value={name} maxlength="24" required aria-describedby={describedBy} aria-invalid={invalid} />
          {/snippet}
        </Field>
        <Field label={t('m.pet.species', 'Species')}>
          {#snippet children({ describedBy, invalid })}
            <select bind:value={species} aria-describedby={describedBy} aria-invalid={invalid}>
              {#each SPECIES as s (s)}<option value={s}>{speciesLabels[s]}</option>{/each}
            </select>
          {/snippet}
        </Field>
        <Button type="submit" variant="primary" {busy}>{t('m.pet.save', 'Save')}</Button>
        {#if failed}<InlineError message={t('m.pet.failed', 'Could not save.')} />{/if}
      </form>
    {/if}
  {:else}
    <p>{t('m.pet.loading', 'Loading')}</p>
  {/if}
  <Button onclick={() => close()}>{t('m.pet.close', 'Close')}</Button>
</section>

<style>
  section {
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  h2,
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
  }
  .muted {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
  .log {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }
  .log li {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
  }
  form {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
  }
</style>
