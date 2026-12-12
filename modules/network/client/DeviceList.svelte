<script lang="ts">
  import type { ModuleApi, Translate } from '@dash/contract';
  import { Button, Empty, InlineError, serial } from '@dash/ui';
  import type { DevicesResponse } from '../manifest.js';
  import { formatDateTime } from './format.js';

  let { api, t, locale, timeZone, canEdit, updatedAt }: {
    api: ModuleApi;
    t: Translate;
    locale: string;
    timeZone: string;
    canEdit: boolean;
    updatedAt: string | null;
  } = $props();

  let list = $state.raw<DevicesResponse | undefined>();
  let failed = $state(false);
  let saveFailed = $state(false);
  let names = $state<Record<string, string>>({});
  let busy = $state<string | null>(null);
  let lastMac = $state<string | null>(null);

  const load = async (): Promise<void> => {
    try {
      list = await api.get<DevicesResponse>('/devices');
      failed = false;
    } catch {
      failed = true; // a rejected promise is not caught by a boundary: show it ourselves
    }
  };

  // Reload on a new snapshot (the device counts are in it).
  $effect(() => {
    void updatedAt;
    void load();
  });

  const name = serial(async (mac: string): Promise<void> => {
    const value = (names[mac] ?? '').trim();
    if (!value) return;
    lastMac = mac;
    busy = mac;
    saveFailed = false;
    try {
      await api.put(`/devices/${mac}`, { name: value, icon: '' });
      names[mac] = '';
      await load();
    } catch {
      saveFailed = true;
    } finally {
      busy = null;
    }
  });
</script>

<section aria-labelledby="net-devices">
  <h4 id="net-devices">{t('m.network.devices', 'Devices')}</h4>
  {#if failed}<InlineError message={t('m.network.devicesFailed', 'Could not load the device list.')} onretry={load} />{/if}
  {#if saveFailed}<InlineError message={t('m.network.nameFailed', 'Could not save the name.')} {...lastMac ? { onretry: () => name(lastMac!) } : {}} />{/if}
  {#if list && !list.available}
    <p class="muted">{t('m.network.helperMissing', 'The device scanner is not running, so devices cannot be listed.')}</p>
  {:else if list && list.devices.length === 0}
    <Empty text={t('m.network.noDevices', 'No devices seen yet.')} />
  {:else if list}
    <table class="devices">
      <thead>
        <tr>
          <th scope="col">{t('m.network.device', 'Device')}</th>
          <th scope="col">{t('m.network.address', 'Address')}</th>
          <th scope="col">{t('m.network.lastSeen', 'Last seen')}</th>
        </tr>
      </thead>
      <tbody>
        {#each list.devices as d (d.mac)}
          <tr class:unknown={!d.known}>
            <th scope="row">
              {#if d.known}
                <span data-user>{d.name}</span>
              {:else}
                <strong>{t('m.network.unknown', 'Unknown')}</strong>
                {#if d.vendor}<span class="muted" data-user>{d.vendor}</span>{/if}
                {#if d.random}<span class="muted">{t('m.network.random', 'private address')}</span>{/if}
              {/if}
              <span class="muted mac" data-value>{d.mac}</span>
              {#if !d.known && canEdit}
                <form
                  class="name"
                  onsubmit={(e) => {
                    e.preventDefault();
                    void name(d.mac);
                  }}
                >
                  <input
                    bind:value={names[d.mac]}
                    maxlength="60"
                    required
                    data-edit
                    aria-label={t('m.network.nameFor', 'Name for this device')}
                  />
                  <Button type="submit" busy={busy === d.mac} data-edit>{t('m.network.save', 'Save name')}</Button>
                </form>
              {/if}
            </th>
            <td data-value>{d.ip}</td>
            <td data-value>{formatDateTime(d.lastSeen, locale, timeZone)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<style>
  .devices { width: 100%; border-collapse: collapse; }
  th, td { text-align: start; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--db-border-color, currentColor); vertical-align: top; }
  th[scope='row'] { font-weight: 400; display: grid; gap: 0.15rem; }
  .unknown strong { border-inline-start: 3px solid var(--db-warn); padding-inline-start: 0.4rem; }
  .muted { color: var(--db-muted); font-size: 0.85rem; }
  .mac { font-family: var(--db-font-mono, monospace); }
  .name { display: flex; gap: 0.5rem; margin-top: 0.25rem; }
  .name input { flex: 1; min-width: 0; font: inherit; }
</style>
