<script lang="ts">
  // The owner's sound preferences, saved on the server and synthesized in the browser.
  import { Button, InlineError } from '@dash/ui';
  import type { ModuleApi, Translate } from '@dash/contract';
  import { soundKinds, type SoundPrefs } from '../manifest.js';
  import { playChime, unlockAudio } from './sound.js';

  let { sound, api, t }: { sound: SoundPrefs; api: ModuleApi; t: Translate } = $props();

  let draft = $state<SoundPrefs>({ kind: 'bell', volume: 60, tick: false });
  let seeded = false;
  $effect.pre(() => {
    if (!seeded) {
      seeded = true;
      draft = { ...sound };
    }
  });
  let failed = $state(false);

  const names = $derived<Record<SoundPrefs['kind'], string>>({
    none: t('m.pomodoro.sound.none', 'None'),
    bell: t('m.pomodoro.sound.bell', 'Bell'),
    soft: t('m.pomodoro.sound.soft', 'Soft'),
    digital: t('m.pomodoro.sound.digital', 'Digital'),
  });

  async function save(): Promise<void> {
    failed = false;
    try {
      await api.put('/sound', { kind: draft.kind, volume: Number(draft.volume), tick: draft.tick });
    } catch {
      failed = true;
    }
  }
  function test(): void {
    unlockAudio();
    playChime(draft.kind, Number(draft.volume));
  }
</script>

<div class="sound" data-edit>
  <h3>{t('m.pomodoro.sound', 'Sound')}</h3>
  <label>
    <span>{t('m.pomodoro.sound.kind', 'End of phase')}</span>
    <select bind:value={draft.kind} onchange={() => void save()}>
      {#each soundKinds as k (k)}<option value={k}>{names[k]}</option>{/each}
    </select>
  </label>
  <label>
    <span>{t('m.pomodoro.sound.volume', 'Volume')}</span>
    <input type="range" min="0" max="100" step="5" bind:value={draft.volume} onchange={() => void save()} />
  </label>
  <label class="check">
    <input type="checkbox" bind:checked={draft.tick} onchange={() => void save()} />
    <span>{t('m.pomodoro.sound.tick', 'Tick while focusing')}</span>
  </label>
  <div><Button onclick={test}>{t('m.pomodoro.sound.test', 'Test sound')}</Button></div>
  <p class="muted">{t('m.pomodoro.sound.hint', 'Sounds play only in an open, visible tab.')}</p>
  {#if failed}<InlineError message={t('m.pomodoro.failed', 'Could not save.')} onretry={save} />{/if}
</div>

<style>
  .sound {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
    font-weight: 600;
  }
  label {
    display: grid;
    gap: 0.2rem;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .muted {
    color: var(--db-muted);
    font-size: 0.85rem;
  }
  select {
    font: inherit;
    padding: 0.4rem;
  }
  @media (pointer: coarse) {
    select,
    input {
      min-height: 44px;
    }
  }
</style>
