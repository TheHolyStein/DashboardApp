<!-- Push notifications on this device (plan 08): switch, minimum level and the list of devices. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from '@dash/ui';
  import { t } from '../../lib/i18n.js';
  import { pushController, type Level, type PushController, type PushDeviceT } from '../../lib/push.js';
  import { session } from '../../lib/session.svelte.js';

  let { controller }: { controller?: PushController } = $props();
  // svelte-ignore state_referenced_locally
  const push = controller ?? pushController();

  const support = push.support();
  let enabled = $state(false);
  let permission = $state(push.permission());
  let busy = $state(false);
  let message = $state<{ kind: 'ok' | 'err'; text: string } | null>(null);
  let minLevel = $state<Level>('warn');
  let devices = $state<PushDeviceT[]>([]);
  let loaded = $state(false);
  let thisId = $state<string | null>(push.thisDeviceId());

  const LEVELS: Array<{ id: Level; label: string }> = [
    { id: 'info', label: t('push.levelInfo', 'Everything (info and above)') },
    { id: 'warn', label: t('push.levelWarn', 'Warnings and critical') },
    { id: 'critical', label: t('push.levelCritical', 'Critical only') },
  ];

  async function load(): Promise<void> {
    try {
      const s = await push.loadSettings();
      minLevel = s.minLevel;
      devices = s.devices;
      loaded = true;
    } catch {
      message = { kind: 'err', text: t('push.loadFailed', 'Could not load the notification settings.') };
    }
  }

  onMount(() => {
    void (async () => {
      enabled = support === 'ok' && (await push.isEnabled());
      thisId = push.thisDeviceId();
      await load();
    })();
  });

  const when = (iso: string): string =>
    new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: session.me?.prefs.timeZone ?? 'UTC' }).format(new Date(iso));

  /** The only place that asks for permission: a click on the switch. */
  async function toggle(): Promise<void> {
    if (busy) return;
    busy = true;
    message = null;
    try {
      if (enabled) {
        await push.disable();
        enabled = false;
      } else {
        const r = await push.enable();
        permission = push.permission();
        enabled = r === 'enabled';
        if (r === 'failed') message = { kind: 'err', text: t('push.failed', 'Could not turn on notifications. Try again.') };
        if (r === 'dismissed') message = { kind: 'err', text: t('push.dismissed', 'Notifications were not allowed. You can try again.') };
      }
      thisId = push.thisDeviceId();
      await load();
    } finally {
      busy = false;
    }
  }

  async function chooseLevel(level: Level): Promise<void> {
    const before = minLevel;
    minLevel = level;
    try {
      await push.setMinLevel(level);
    } catch {
      minLevel = before;
      message = { kind: 'err', text: t('push.levelFailed', 'Could not save the minimum level.') };
    }
  }

  async function remove(d: PushDeviceT): Promise<void> {
    message = null;
    try {
      await push.removeDevice(d.id);
      if (d.id === thisId) {
        enabled = false;
        thisId = null;
      }
      devices = devices.filter((x) => x.id !== d.id);
    } catch {
      message = { kind: 'err', text: t('push.removeFailed', 'Could not remove the device.') };
    }
  }
</script>

<div class="st">
  <section aria-labelledby="push-h">
    <h3 id="push-h">{t('push.title', 'Notifications')}</h3>
    {#if support === 'ios-install'}
      <p class="muted" data-testid="push-ios">
        {t('push.iosInstall', 'On iPhone and iPad, install the dashboard first: open the Share menu in Safari, choose "Add to Home Screen", then open the dashboard from its icon and come back here.')}
      </p>
    {:else if support === 'unsupported'}
      <p class="muted" data-testid="push-unsupported">{t('push.unsupported', 'This browser cannot receive push notifications.')}</p>
    {:else}
      <label class="row" style="display:flex">
        <input type="checkbox" role="switch" checked={enabled} disabled={busy || permission === 'denied'} onchange={() => void toggle()} />
        {t('push.thisDevice', 'Notifications on this device')}
      </label>
      {#if permission === 'denied'}
        <p class="err" role="alert" data-testid="push-denied">
          {t('push.denied', 'Notifications are blocked for this site. Allow them in the browser or system settings for this site, then reload this page.')}
        </p>
      {/if}
    {/if}
    {#if message}<p class={message.kind} role={message.kind === 'err' ? 'alert' : 'status'}>{message.text}</p>{/if}
  </section>

  <section aria-labelledby="push-lvl">
    <h3 id="push-lvl">{t('push.minLevel', 'Send me notifications for')}</h3>
    <label>
      <span class="muted">{t('push.minLevelHelp', 'Notifications are only pushed while the dashboard is not open on screen.')}</span>
      <select value={minLevel} disabled={!loaded} onchange={(e) => void chooseLevel(e.currentTarget.value as Level)}>
        {#each LEVELS as l (l.id)}<option value={l.id}>{l.label}</option>{/each}
      </select>
    </label>
  </section>

  <section aria-labelledby="push-dev">
    <h3 id="push-dev">{t('push.devices', 'Devices')}</h3>
    {#if loaded && devices.length === 0}<p class="muted">{t('push.noDevices', 'No devices yet.')}</p>{/if}
    <ul class="plain">
      {#each devices as d (d.id)}
        <li class="card">
          <span>
            <strong>{d.ua ?? t('push.unknownDevice', 'Unknown device')}</strong>
            {#if d.id === thisId}<span class="muted">({t('push.thisOne', 'this device')})</span>{/if}
            <span class="muted">{t('push.added', 'added {when}', { when: when(d.createdAt) })}</span>
          </span>
          <div class="row"><Button variant="danger" onclick={() => void remove(d)}>{t('push.remove', 'Remove')}</Button></div>
        </li>
      {/each}
    </ul>
  </section>
</div>
