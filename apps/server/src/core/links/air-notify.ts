// Poor air -> a notification for everyone, at most once an hour per sensor and level.
import type { Link } from './registry.js';

const HOUR_MS = 3_600_000;

export const airNotifyLink: Link = {
  id: 'air-notify',
  name: 'Air quality notice',
  description: 'Tells everyone to ventilate when an air sensor reports a warning or a critical level.',
  needs: [],
  defaultOn: true,
  on: {
    'air.threshold': (e, ctx) => {
      if (e.level === 'ok') return;
      const key = `${e.sensorId}:${e.level}`;
      const last = ctx.state.get<Record<string, number>>('last') ?? {};
      const at = ctx.now().getTime();
      if (last[key] !== undefined && at - last[key] < HOUR_MS) return;
      // Entries older than an hour no longer matter.
      const kept = Object.fromEntries(Object.entries(last).filter(([, t]) => at - t < HOUR_MS));
      ctx.state.set('last', { ...kept, [key]: at });
      ctx.notify({
        level: e.level === 'crit' ? 'critical' : 'warn',
        title: `Ventilate: ${e.metric} ${e.value}`,
        titleKey: 'links.air.ventilate',
        vars: { metric: e.metric, value: e.value },
        dedupeKey: `links.air.${key}`,
      });
    },
  },
};
