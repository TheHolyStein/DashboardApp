// A finished timer -> the lights flash once.
import { z } from 'zod';
import type { Link } from './registry.js';

const options = z.object({ target: z.string().default('all') });

export const timerWledLink: Link = {
  id: 'timer-wled',
  name: 'Timer flash',
  description: 'Flashes the lights when a timer or a focus phase finishes.',
  needs: [['clock', 'focus'], 'wled'],
  defaultOn: true,
  options,
  on: {
    'timer.finished': (_timer, ctx) => {
      ctx.publish('wled.apply.request', { target: (ctx.options as z.infer<typeof options>).target, flash: true });
    },
  },
};
