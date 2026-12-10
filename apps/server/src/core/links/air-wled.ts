// Air quality -> light colour (amber on warn, red on crit), restoring the previous look when it is fine again.
import { z } from 'zod';
import type { Link } from './registry.js';

const options = z.object({ target: z.string().default('') });
type Level = 'ok' | 'warn' | 'crit';
const RANK: Record<Level, number> = { ok: 0, warn: 1, crit: 2 };
const COLOR: Record<'warn' | 'crit', string> = { warn: '#ffb000', crit: '#ff2000' };

export const airWledLink: Link = {
  id: 'air-wled',
  name: 'Air quality light',
  description: 'Colours the lights amber or red while the air is poor and puts them back when it is fine. Does nothing until a target is set.',
  needs: ['wled'],
  defaultOn: true,
  options,
  on: {
    'air.threshold': (e, ctx) => {
      const { target } = ctx.options as z.infer<typeof options>;
      if (target.trim() === '') return;
      // The worst level over all sensors decides, so one sensor recovering does not hide another that still warns.
      const levels = { ...(ctx.state.get<Record<string, Level>>('levels') ?? {}), [e.sensorId]: e.level };
      if (e.level === 'ok') delete levels[e.sensorId];
      ctx.state.set('levels', levels);
      const worst = Object.values(levels).reduce<Level>((w, l) => (RANK[l] > RANK[w] ? l : w), 'ok');
      if (worst === 'ok') {
        ctx.state.set('activeTarget', null);
        ctx.publish('wled.apply.request', { target, restore: true });
      } else {
        ctx.state.set('activeTarget', target);
        ctx.publish('wled.apply.request', { target, color: COLOR[worst] });
      }
    },
  },
  // Switched off, or pointed at another target, while a colour is showing: put the old target back.
  changed(ctx, active) {
    const old = ctx.state.get<string | null>('activeTarget') ?? null;
    if (old === null) return;
    if (active && (ctx.options as z.infer<typeof options>).target === old) return;
    ctx.state.set('activeTarget', null);
    ctx.state.set('levels', {});
    ctx.publish('wled.apply.request', { target: old, restore: true });
  },
};
