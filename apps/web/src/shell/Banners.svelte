<script lang="ts">
  import { Button } from '@dash/ui';
  import { userFormat } from '../lib/host.js';
  import { t } from '../lib/i18n.js';
  import { offline as offlineStore } from '../lib/offline.svelte.js';
  import { session } from '../lib/session.svelte.js';
  import { stream, type StreamStatus } from '../lib/stream.svelte.js';
  import { updater } from '../lib/update.svelte.js';

  let {
    status = undefined,
    update = updater,
    syncedAt = undefined,
    retry = undefined,
  }: {
    status?: StreamStatus | undefined;
    update?: { available: boolean; apply(): void };
    /** Epoch ms of the data shown; default: the stored state's save time, else the newest snapshot. */
    syncedAt?: number | null | undefined;
    /** Default: reconnect the session (stored state) or the stream. */
    retry?: (() => void | Promise<void>) | undefined;
  } = $props();

  let retrying = $state(false);
  async function doRetry(): Promise<void> {
    retrying = true;
    try {
      if (retry) await retry();
      else if (offlineStore.restored) await offlineStore.tryReconnect();
      else {
        stream.reconnect();
        await session.refresh();
      }
    } catch {
      /* still offline: the banner stays */
    } finally {
      retrying = false;
    }
  }

  const synced = $derived.by((): number | null => {
    if (syncedAt !== undefined) return syncedAt;
    if (offlineStore.savedAt !== null) return offlineStore.savedAt;
    let max: number | null = null;
    for (const s of Object.values(stream.snapshots)) {
      const ms = s.updatedAt ? Date.parse(s.updatedAt) : NaN;
      if (!Number.isNaN(ms) && (max === null || ms > max)) max = ms;
    }
    return max;
  });
  const syncedText = $derived.by((): string | null => {
    if (synced === null) return null;
    const { locale, timeZone } = userFormat();
    try {
      return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short', timeZone }).format(synced);
    } catch {
      return new Intl.DateTimeFormat('en', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(synced);
    }
  });

  const APPLY_RETRY_MS = 10_000;
  let applying = $state(false);
  function apply(): void {
    applying = true; // the page reloads; a second click would only post another SKIP_WAITING
    update.apply();
    // No controllerchange (no reload) after a while: let the user retry.
    setTimeout(() => (applying = false), APPLY_RETRY_MS);
  }

  const offline = $derived((status ?? stream.status) === 'offline');
</script>

{#if offline}
  <div class="banner" role="status" data-testid="offline-banner">
    <span>
      {syncedText === null
        ? t('banner.offline', 'Offline — showing last data')
        : t('banner.offlineSince', 'Offline — showing data from {time}', { time: syncedText })}
    </span>
    <Button disabled={retrying} onclick={() => void doRetry()}>{t('banner.retry', 'Retry')}</Button>
  </div>
{/if}
{#if update.available}
  <div class="banner update" role="status">
    <span>{t('banner.update', 'Update available — reload')}</span>
    <Button variant="primary" disabled={applying} onclick={apply}>{t('banner.updateAction', 'Reload')}</Button>
  </div>
{/if}

<style>
  .banner {
    display: flex; gap: 0.75rem; align-items: center; justify-content: center; margin: 0; padding: 0.25rem 0.75rem; font-size: 0.85em;
    color: var(--db-fg, #15181d); background: var(--db-surface, #fff); border-bottom: var(--db-border, 1px solid #c9ced6);
  }
</style>
