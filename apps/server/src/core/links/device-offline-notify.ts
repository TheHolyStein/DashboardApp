// A device that went offline -> a warning for the admins, at most once per device every 6 hours.
import type { FeatureDeps } from '../features.js';
import type { Link } from './registry.js';

const SIX_HOURS_MS = 6 * 3_600_000;

export function deviceOfflineNotifyLink(deps: Pick<FeatureDeps, 'auth'>): Link {
  return {
    id: 'device-offline-notify',
    name: 'Device offline notice',
    description: 'Tells the administrators when a device (a light board, a sensor) stops answering.',
    needs: [],
    defaultOn: true,
    on: {
      'device.offline': (e, ctx) => {
        const key = `${e.kind}:${e.id}`;
        const last = ctx.state.get<Record<string, number>>('last') ?? {};
        const at = ctx.now().getTime();
        if (last[key] !== undefined && at - last[key] < SIX_HOURS_MS) return;
        const kept = Object.fromEntries(Object.entries(last).filter(([, t]) => at - t < SIX_HOURS_MS));
        ctx.state.set('last', { ...kept, [key]: at });
        const admins = deps.auth.listUsers().filter((u) => u.role === 'admin').map((u) => u.id);
        if (admins.length === 0) return;
        ctx.notify({
          level: 'warn',
          title: `${e.name} is offline`,
          titleKey: 'links.device.offline',
          vars: { name: e.name },
          userIds: admins,
          dedupeKey: `links.device.${key}`,
        });
      },
    },
  };
}
