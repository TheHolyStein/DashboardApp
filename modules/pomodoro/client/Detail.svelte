<script lang="ts">
  // Pomodoro detail: the full timer with every control, label, presets, sound and stats. Everything that changes data
  // or reads caller-scoped routes needs level edit and the owner (not rendered on a shared page).
  import { onMount, untrack } from 'svelte';
  import { Button, ConfirmButton, InlineError, serial } from '@dash/ui';
  import type { DetailProps } from '@dash/contract';
  import type { PresetList, Settings, Snapshot, Stats } from '../manifest.js';
  import Ring from './Ring.svelte';
  import Presets from './Presets.svelte';
  import SoundSettings from './SoundSettings.svelte';
  import StatsView from './StatsView.svelte';
  import { useLive } from './live.svelte.js';
  import { unlockAudio } from './sound.js';
  import { accept, displaySec, fractionOf, isWaiting, mmss, phaseLabel } from './timer.js';

  let { data, level, isOwner, api, t, locale, timeZone }: DetailProps<Snapshot, Settings> = $props();

  const live = useLive(() => data, () => isOwner, () => api);
  const held = $derived(live.held);
  const readout = $derived(mmss(displaySec(held, live.nowMs)));
  const fraction = $derived(fractionOf(held, live.nowMs));
  const paused = $derived(held.phase !== 'idle' && held.endsAt === null);
  const waiting = $derived(isWaiting(held));
  const canEdit = $derived(level === 'edit' && isOwner);

  let busy = $state(false);
  let failed = $state(false);
  let lastType = 'start';
  let loadFailed = $state(false);
  let stats = $state.raw<Stats | undefined>(undefined);
  let list = $state.raw<PresetList | undefined>(undefined);
  let labelInput = $state('');
  // The input shows the label the server holds (empty after a reset); typing changes it until the next start.
  const serverLabel = $derived(live.mine.label);
  $effect(() => {
    const label = serverLabel;
    untrack(() => {
      labelInput = label ?? '';
    });
  });

  const send = serial(async (type: string): Promise<void> => {
    busy = true;
    failed = false;
    lastType = type;
    try {
      const body = type === 'start' ? { type, label: labelInput.trim() } : { type };
      live.apply(await api.post<Snapshot>('/action', body));
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  });

  async function load(): Promise<void> {
    try {
      const [s, l] = await Promise.all([api.get<Stats>('/stats', { days: 14 }), api.get<PresetList>('/presets')]);
      stats = stats ? accept(stats, s) : s;
      list = list ? accept(list, l) : l;
      loadFailed = false;
    } catch {
      loadFailed = true;
    }
  }
  const onlist = (l: PresetList): void => {
    list = list ? accept(list, l) : l;
  };

  onMount(() => {
    if (canEdit) void load();
  });

  // A finished round or a new round changes the counts, the series and the recent labels: read them again.
  let seen = untrack(() => `${held.round}:${held.phase}`);
  $effect(() => {
    const key = `${held.round}:${held.phase}`;
    untrack(() => {
      if (key !== seen) {
        seen = key;
        if (canEdit) void load();
      }
    });
  });
</script>

<section class="pomodoro-detail">
  <h2>{t('m.pomodoro.detail', 'Pomodoro timer')}</h2>
  <div class="timer">
    <Ring {fraction} label={t('m.pomodoro.ringLabel', '{time} left', { time: readout })} text={readout} />
    <div class="status">
      <p><span>{phaseLabel(held, t)}</span>{#if paused && !waiting} <span class="muted">{t('m.pomodoro.paused', 'Paused')}</span>{/if}</p>
      <p><span>{t('m.pomodoro.rounds', 'Rounds')}</span> <span data-value>{held.completedToday}/{held.goal}</span></p>
      {#if canEdit}
        <p class="muted" data-user>{live.mine.preset.name}</p>
        {#if live.mine.label}<p data-user>{live.mine.label}</p>{/if}
      {/if}
    </div>
  </div>

  {#if canEdit}
    {#if held.phase === 'idle'}
      <label class="label" data-edit>
        <span>{t('m.pomodoro.label', 'Task label (optional)')}</span>
        <input type="text" maxlength="60" list="pomodoro-labels" bind:value={labelInput} />
        <datalist id="pomodoro-labels">
          {#each list?.labels ?? [] as l (l)}<option value={l}></option>{/each}
        </datalist>
      </label>
    {/if}
    <div class="controls">
      {#if held.phase === 'idle'}
        <Button data-edit {busy} variant="primary" onclick={() => { unlockAudio(); void send('start'); }}>{t('m.pomodoro.start', 'Start')}</Button>
      {:else if paused}
        <Button data-edit {busy} variant="primary" onclick={() => { unlockAudio(); void send('resume'); }}>{waiting ? t('m.pomodoro.start', 'Start') : t('m.pomodoro.resume', 'Resume')}</Button>
      {:else}
        <Button data-edit {busy} onclick={() => void send('pause')}>{t('m.pomodoro.pause', 'Pause')}</Button>
      {/if}
      {#if held.phase !== 'idle'}
        <Button data-edit {busy} onclick={() => void send('skip')}>{t('m.pomodoro.skip', 'Skip')}</Button>
        <span data-edit><ConfirmButton label={t('m.pomodoro.reset', 'Reset')} confirmLabel={t('m.pomodoro.resetConfirm', 'Reset timer?')} disabled={busy} onconfirm={() => send('reset')} /></span>
      {/if}
    </div>
    {#if failed}<InlineError message={t('m.pomodoro.failed', 'Could not save.')} onretry={() => send(lastType)} />{/if}

    {#if list}<Presets {list} idle={held.phase === 'idle'} {api} {t} {onlist} />{/if}
    {#if live.mine.rev >= 0}<SoundSettings sound={live.mine.sound} {api} {t} />{/if}
    {#if stats}<StatsView {stats} {t} {locale} {timeZone} />{/if}
    {#if loadFailed}<InlineError message={t('m.pomodoro.loadFailed', 'Could not load the saved data.')} onretry={load} />{/if}
  {/if}
</section>

<style>
  .pomodoro-detail {
    container-type: inline-size;
    display: grid;
    gap: 0.75rem;
    color: var(--db-fg);
  }
  h2,
  p {
    margin: 0;
  }
  h2 {
    font-size: 1.1rem;
  }
  .timer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 1rem;
  }
  .status {
    display: grid;
    gap: 0.35rem;
  }
  .muted {
    color: var(--db-muted);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .label {
    display: grid;
    gap: 0.2rem;
  }
  input[type='text'] {
    font: inherit;
    padding: 0.4rem 0.5rem;
  }
  @media (pointer: coarse) {
    input {
      min-height: 44px;
    }
  }
</style>
