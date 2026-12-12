<script lang="ts">
  // Instance settings: which boards or groups this tile shows, and whether it has brightness sliders.
  import type { SettingsProps } from '@dash/contract';
  import { InlineError } from '@dash/ui';
  import type { Settings, Snapshot } from '../manifest.js';
  import AdminSettings from './AdminSettings.svelte';

  let { value, onChange, api, t }: SettingsProps<Settings> = $props();

  let known = $state.raw<Snapshot | null>(null);
  let failed = $state(false);
  let admin = $state(false);

  $effect(() => {
    api
      .get<{ admin: boolean }>('/me')
      .then((m) => (admin = m.admin))
      .catch(() => {
        admin = false;
      });
  });

  $effect(() => {
    api
      .get<Snapshot>('/state')
      .then((s) => (known = s))
      .catch(() => {
        failed = true;
      });
  });

  const current = $derived<Settings>({ targets: value?.targets ?? [], showBrightness: value?.showBrightness ?? false });
  const options = $derived([...(known?.groups ?? []), ...(known?.boards ?? [])]);

  function toggle(id: string, on: boolean): void {
    const next = options.map((o) => o.id).filter((x) => (x === id ? on : current.targets.includes(x)));
    onChange({ ...current, targets: next });
  }
</script>

<div class="wl-settings">
  <fieldset>
    <legend>{t('m.wled.targets', 'Buttons on the tile')}</legend>
    <p class="help">{t('m.wled.targetsHelp', 'Leave all unticked to show every group, then every board.')}</p>
    {#if failed}
      <InlineError message={t('m.wled.stateFailed', 'Could not load the lights.')} />
    {/if}
    {#each options as o (o.id)}
      <label>
        <input type="checkbox" checked={current.targets.includes(o.id)} onchange={(e) => toggle(o.id, e.currentTarget.checked)} />
        <span data-user>{o.name}</span>
      </label>
    {/each}
  </fieldset>
  <label>
    <input type="checkbox" checked={current.showBrightness} onchange={(e) => onChange({ ...current, showBrightness: e.currentTarget.checked })} />
    {t('m.wled.showBrightness', 'Show brightness sliders')}
  </label>
  {#if admin}<AdminSettings {api} {t} />{/if}
</div>

<style>
  .wl-settings { display: grid; gap: 0.75rem; }
  fieldset { display: grid; gap: 0.25rem; border: var(--db-border); border-radius: var(--db-radius); }
  label { display: flex; align-items: center; gap: 0.5rem; }
  .help { margin: 0; color: var(--db-muted); }
</style>
